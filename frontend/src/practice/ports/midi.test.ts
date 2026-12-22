import { FakeAudioContext } from '../../test/audio';
import { FakeMidiAccess, FakeMidiInput } from '../../test/midi';
import type { Hit } from '../types';
import { BLE_MIDI_CHARACTERISTIC, BLE_MIDI_SERVICE } from './bleMidi';
import { CalibrationError } from './calibration';
import { MidiPort, type MidiEnvironment, type BluetoothLike } from './midi';

/** Um contexto cujo som do instante 0 sai em 1000 ms de performance.now(). */
function fakeClock() {
  const ctx = Object.assign(new FakeAudioContext(), {
    getOutputTimestamp: () => ({ contextTime: 1, performanceTime: 2000 }),
  });
  return ctx as unknown as AudioContext;
}

function setup(env: Partial<MidiEnvironment> = {}) {
  const input = new FakeMidiInput('TD-07');
  const access = new FakeMidiAccess([input]);
  const environment: MidiEnvironment = {
    requestMIDIAccess: () => Promise.resolve(access as unknown as MIDIAccess),
    now: () => 0,
    ...env,
  };
  const port = new MidiPort(() => environment);
  const hits: Hit[] = [];
  port.onHit((b) => hits.push(b));
  return { port, input, access, hits };
}

/** Deixa as promessas do navegador falso resolverem. */
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('porta MIDI (#294)', () => {
  it('declara o que mede', () => {
    const { port } = setup();
    expect(port.measures).toEqual({
      time: 'measured',
      accent: 'measured',
      whereHit: true,
      hand: false,
    });
  });

  it('sem Web MIDI nem Bluetooth, o navegador não tem suporte', () => {
    const port = new MidiPort(() => ({ now: () => 0 }));
    expect(port.state).toEqual({ kind: 'unsupported' });
    port.open();
    expect(port.state).toEqual({ kind: 'unsupported' });
  });

  it('pede o MIDI, mostra a bateria conectada e percebe quando ela some', async () => {
    const { port, input, access } = setup();
    const onChange = vi.fn();
    port.onStateChange(onChange);
    expect(port.state).toEqual({ kind: 'closed' });
    port.open();
    expect(port.state).toEqual({ kind: 'searching' });
    await flush();
    expect(port.state).toEqual({ kind: 'connected', name: 'TD-07', via: 'midi' });
    input.state = 'disconnected';
    access.change();
    expect(port.state).toEqual({ kind: 'disconnected', bluetooth: false });
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('MIDI negado pelo navegador', async () => {
    const { port } = setup({ requestMIDIAccess: () => Promise.reject(new Error('denied')) });
    port.open();
    await flush();
    expect(port.state).toEqual({ kind: 'denied', bluetooth: false });
  });

  it('cada nota vira uma batida no relógio do áudio, com força, peça e zona', async () => {
    const { port, input, hits } = setup();
    port.open();
    await flush();
    // Antes de iniciar, nada vira batida.
    input.hit(38, 100, 2100);
    expect(hits).toEqual([]);

    await port.start(fakeClock());
    input.hit(38, 127, 2250);
    input.hit(50, 64, 2500);
    input.hit(36, 90, 2600);
    // Nota solta (velocity 0 e nota desligada) e pedal do chimbal não são batidas.
    input.hit(38, 0, 2700);
    input.send([0x89, 38, 64], 2710);
    input.hit(44, 80, 2720);
    // Nota fora do mapa: batida sem peça.
    input.hit(60, 127, 2800);
    expect(hits).toEqual([
      { t: 1250, force: 1, piece: 'snare', zone: 'head', source: 'midi' },
      { t: 1500, force: 64 / 127, piece: 'tom1', zone: 'rim', source: 'midi' },
      { t: 1600, force: 90 / 127, piece: 'kick', source: 'midi' },
      { t: 1800, force: 1, source: 'midi' },
    ]);

    port.stop();
    input.hit(38, 100, 2900);
    expect(hits).toHaveLength(4);
  });

  it('as duas notas de um flam chegam como duas batidas', async () => {
    const { port, input, hits } = setup();
    await port.start(fakeClock());
    await flush();
    input.hit(38, 40, 2980);
    input.hit(38, 115, 3000);
    expect(hits.map((b) => b.t)).toEqual([1980, 2000]);
    expect(hits.map((b) => Math.round((b.force ?? 0) * 127))).toEqual([40, 115]);
  });

  it('a calibração mede o atraso e a porta passa a descontá-lo', async () => {
    const { port, input, hits } = setup();
    await port.start(fakeClock());
    await flush();
    const clicks = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);
    // Cada batida chega 32 ms depois do clique (performance = contexto + 1000).
    for (const c of clicks) input.hit(38, 100, c + 1000 + 32);
    const lat = await port.calibrate({ sounds: clicks.map((t) => ({ t, kind: 'click' })) });
    expect(lat).toMatchObject({ ms: 32, spread: 0, hits: 12, clicks: 12 });
    expect(port.latency?.ms).toBe(32);

    hits.length = 0;
    await port.start(fakeClock());
    input.hit(38, 100, 5032);
    expect(hits[0]?.t).toBe(4000);
  });

  it('a calibração sem batidas suficientes rejeita dizendo quantas casaram', async () => {
    const { port, input } = setup();
    await port.start(fakeClock());
    await flush();
    const clicks = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);
    for (const c of clicks.slice(0, 3)) input.hit(38, 100, c + 1000 + 20);
    const err = await port
      .calibrate({ sounds: clicks.map((t) => ({ t, kind: 'click' })) })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CalibrationError);
    expect(err).toMatchObject({ found: 3, clicks: 12 });
    expect(port.latency).toBeNull();
  });

  describe('Bluetooth direto', () => {
    function fakeBluetooth() {
      const characteristic = Object.assign(new EventTarget(), {
        value: null as DataView | null,
        startNotifications: () => Promise.resolve(),
      });
      const device = Object.assign(new EventTarget(), {
        name: 'TD-07 MIDI',
        gatt: {
          connect: () =>
            Promise.resolve({
              getPrimaryService: (uuid: string) => {
                expect(uuid).toBe(BLE_MIDI_SERVICE);
                return Promise.resolve({
                  getCharacteristic: (c: string) => {
                    expect(c).toBe(BLE_MIDI_CHARACTERISTIC);
                    return Promise.resolve(characteristic);
                  },
                });
              },
            }),
          disconnect: vi.fn(),
        },
      });
      const bluetooth: BluetoothLike = { requestDevice: () => Promise.resolve(device) };
      /** Um pacote chegando em `timeStamp` (ms de performance.now()). */
      const packet = (bytes: number[], timeStamp: number) => {
        characteristic.value = new DataView(new Uint8Array(bytes).buffer);
        const e = new Event('characteristicvaluechanged');
        Object.defineProperty(e, 'timeStamp', { value: timeStamp });
        characteristic.dispatchEvent(e);
      };
      return { bluetooth, device, packet };
    }

    it('conecta pela página e lê as notas', async () => {
      const bt = fakeBluetooth();
      const { port, input, hits } = setup({ bluetooth: bt.bluetooth });
      port.open();
      await flush();
      await port.connectBluetooth();
      expect(port.state).toEqual({ kind: 'connected', name: 'TD-07 MIDI', via: 'bluetooth' });
      await port.start(fakeClock());
      bt.packet([0x80, 0x8a, 0x99, 38, 40, 0x9e, 38, 110], 3000);
      expect(hits.map((b) => b.t)).toEqual([1980, 2000]);
      // Conectada pelo Bluetooth, o MIDI do sistema fica de fora (sem notas em dobro).
      input.hit(38, 100, 3100);
      expect(hits).toHaveLength(2);

      bt.device.dispatchEvent(new Event('gattserverdisconnected'));
      expect(port.state).toEqual({ kind: 'connected', name: 'TD-07', via: 'midi' });
    });

    it('fechar a lista do Chrome volta como estava; erro mostra a falha', async () => {
      const cancelled = Object.assign(new Error('sem escolha'), { name: 'NotFoundError' });
      const { port } = setup({
        requestMIDIAccess: undefined,
        bluetooth: { requestDevice: () => Promise.reject(cancelled) },
      });
      port.open();
      expect(port.state).toEqual({ kind: 'disconnected', bluetooth: true });
      await port.connectBluetooth();
      expect(port.state).toEqual({ kind: 'disconnected', bluetooth: true });

      const failing = setup({
        requestMIDIAccess: undefined,
        bluetooth: { requestDevice: () => Promise.reject(new Error('GATT')) },
      }).port;
      failing.open();
      await failing.connectBluetooth();
      expect(failing.state).toEqual({ kind: 'disconnected', bluetooth: true, failed: true });
    });
  });
});
