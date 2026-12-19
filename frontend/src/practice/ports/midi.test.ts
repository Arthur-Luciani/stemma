import { FakeAudioContext } from '../../test/audio';
import { FakeMidiAccess, FakeMidiInput } from '../../test/midi';
import type { Batida } from '../types';
import { BLE_MIDI_CARACTERISTICA, BLE_MIDI_SERVICO } from './bleMidi';
import { ErroCalibracao } from './calibracao';
import { PortaMidi, type AmbienteMidi, type BluetoothLike } from './midi';

/** Um contexto cujo som do instante 0 sai em 1000 ms de performance.now(). */
function relogio() {
  const ctx = Object.assign(new FakeAudioContext(), {
    getOutputTimestamp: () => ({ contextTime: 1, performanceTime: 2000 }),
  });
  return ctx as unknown as AudioContext;
}

function setup(amb: Partial<AmbienteMidi> = {}) {
  const input = new FakeMidiInput('TD-07');
  const access = new FakeMidiAccess([input]);
  const ambiente: AmbienteMidi = {
    requestMIDIAccess: () => Promise.resolve(access as unknown as MIDIAccess),
    agora: () => 0,
    ...amb,
  };
  const porta = new PortaMidi(() => ambiente);
  const batidas: Batida[] = [];
  porta.aoBater((b) => batidas.push(b));
  return { porta, input, access, batidas };
}

/** Deixa as promessas do navegador falso resolverem. */
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('porta MIDI (#294)', () => {
  it('declara o que mede', () => {
    const { porta } = setup();
    expect(porta.mede).toEqual({ tempo: 'medido', acento: 'medido', ondeBateu: true, mao: false });
  });

  it('sem Web MIDI nem Bluetooth, o navegador não tem suporte', () => {
    const porta = new PortaMidi(() => ({ agora: () => 0 }));
    expect(porta.estado).toEqual({ tipo: 'sem-suporte' });
    porta.abrir();
    expect(porta.estado).toEqual({ tipo: 'sem-suporte' });
  });

  it('pede o MIDI, mostra a bateria conectada e percebe quando ela some', async () => {
    const { porta, input, access } = setup();
    const mudou = vi.fn();
    porta.aoMudarEstado(mudou);
    expect(porta.estado).toEqual({ tipo: 'fechado' });
    porta.abrir();
    expect(porta.estado).toEqual({ tipo: 'procurando' });
    await flush();
    expect(porta.estado).toEqual({ tipo: 'conectado', nome: 'TD-07', via: 'midi' });
    input.state = 'disconnected';
    access.change();
    expect(porta.estado).toEqual({ tipo: 'desconectado', bluetooth: false });
    expect(mudou).toHaveBeenCalledTimes(3);
  });

  it('MIDI negado pelo navegador', async () => {
    const { porta } = setup({ requestMIDIAccess: () => Promise.reject(new Error('negado')) });
    porta.abrir();
    await flush();
    expect(porta.estado).toEqual({ tipo: 'negado', bluetooth: false });
  });

  it('cada nota vira uma batida no relógio do áudio, com força, peça e zona', async () => {
    const { porta, input, batidas } = setup();
    porta.abrir();
    await flush();
    // Antes de iniciar, nada vira batida.
    input.hit(38, 100, 2100);
    expect(batidas).toEqual([]);

    await porta.iniciar(relogio());
    input.hit(38, 127, 2250);
    input.hit(50, 64, 2500);
    input.hit(36, 90, 2600);
    // Nota solta (velocity 0 e nota desligada) e pedal do chimbal não são batidas.
    input.hit(38, 0, 2700);
    input.send([0x89, 38, 64], 2710);
    input.hit(44, 80, 2720);
    // Nota fora do mapa: batida sem peça.
    input.hit(60, 127, 2800);
    expect(batidas).toEqual([
      { t: 1250, forca: 1, peca: 'caixa', zona: 'pele', origem: 'midi' },
      { t: 1500, forca: 64 / 127, peca: 'tom1', zona: 'aro', origem: 'midi' },
      { t: 1600, forca: 90 / 127, peca: 'bumbo', origem: 'midi' },
      { t: 1800, forca: 1, origem: 'midi' },
    ]);

    porta.parar();
    input.hit(38, 100, 2900);
    expect(batidas).toHaveLength(4);
  });

  it('as duas notas de um flam chegam como duas batidas', async () => {
    const { porta, input, batidas } = setup();
    await porta.iniciar(relogio());
    await flush();
    input.hit(38, 40, 2980);
    input.hit(38, 115, 3000);
    expect(batidas.map((b) => b.t)).toEqual([1980, 2000]);
    expect(batidas.map((b) => Math.round((b.forca ?? 0) * 127))).toEqual([40, 115]);
  });

  it('a calibração mede o atraso e a porta passa a descontá-lo', async () => {
    const { porta, input, batidas } = setup();
    await porta.iniciar(relogio());
    await flush();
    const cliques = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);
    // Cada batida chega 32 ms depois do clique (performance = contexto + 1000).
    for (const c of cliques) input.hit(38, 100, c + 1000 + 32);
    const lat = await porta.calibrar({ sons: cliques.map((t) => ({ t, tipo: 'clique' })) });
    expect(lat).toMatchObject({ ms: 32, variacao: 0, batidas: 12, cliques: 12 });
    expect(porta.latencia?.ms).toBe(32);

    batidas.length = 0;
    await porta.iniciar(relogio());
    input.hit(38, 100, 5032);
    expect(batidas[0]?.t).toBe(4000);
  });

  it('a calibração sem batidas suficientes rejeita dizendo quantas casaram', async () => {
    const { porta, input } = setup();
    await porta.iniciar(relogio());
    await flush();
    const cliques = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);
    for (const c of cliques.slice(0, 3)) input.hit(38, 100, c + 1000 + 20);
    const err = await porta
      .calibrar({ sons: cliques.map((t) => ({ t, tipo: 'clique' })) })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErroCalibracao);
    expect(err).toMatchObject({ encontradas: 3, cliques: 12 });
    expect(porta.latencia).toBeNull();
  });

  describe('Bluetooth direto', () => {
    function fakeBluetooth() {
      const carac = Object.assign(new EventTarget(), {
        value: null as DataView | null,
        startNotifications: () => Promise.resolve(),
      });
      const dispositivo = Object.assign(new EventTarget(), {
        name: 'TD-07 MIDI',
        gatt: {
          connect: () =>
            Promise.resolve({
              getPrimaryService: (uuid: string) => {
                expect(uuid).toBe(BLE_MIDI_SERVICO);
                return Promise.resolve({
                  getCharacteristic: (c: string) => {
                    expect(c).toBe(BLE_MIDI_CARACTERISTICA);
                    return Promise.resolve(carac);
                  },
                });
              },
            }),
          disconnect: vi.fn(),
        },
      });
      const bluetooth: BluetoothLike = { requestDevice: () => Promise.resolve(dispositivo) };
      /** Um pacote chegando em `timeStamp` (ms de performance.now()). */
      const pacote = (bytes: number[], timeStamp: number) => {
        carac.value = new DataView(new Uint8Array(bytes).buffer);
        const e = new Event('characteristicvaluechanged');
        Object.defineProperty(e, 'timeStamp', { value: timeStamp });
        carac.dispatchEvent(e);
      };
      return { bluetooth, dispositivo, pacote };
    }

    it('conecta pela página e lê as notas', async () => {
      const bt = fakeBluetooth();
      const { porta, input, batidas } = setup({ bluetooth: bt.bluetooth });
      porta.abrir();
      await flush();
      await porta.conectarBluetooth();
      expect(porta.estado).toEqual({ tipo: 'conectado', nome: 'TD-07 MIDI', via: 'bluetooth' });
      await porta.iniciar(relogio());
      bt.pacote([0x80, 0x8a, 0x99, 38, 40, 0x9e, 38, 110], 3000);
      expect(batidas.map((b) => b.t)).toEqual([1980, 2000]);
      // Conectada pelo Bluetooth, o MIDI do sistema fica de fora (sem notas em dobro).
      input.hit(38, 100, 3100);
      expect(batidas).toHaveLength(2);

      bt.dispositivo.dispatchEvent(new Event('gattserverdisconnected'));
      expect(porta.estado).toEqual({ tipo: 'conectado', nome: 'TD-07', via: 'midi' });
    });

    it('fechar a lista do Chrome volta como estava; erro mostra a falha', async () => {
      const cancelou = Object.assign(new Error('sem escolha'), { name: 'NotFoundError' });
      const { porta } = setup({
        requestMIDIAccess: undefined,
        bluetooth: { requestDevice: () => Promise.reject(cancelou) },
      });
      porta.abrir();
      expect(porta.estado).toEqual({ tipo: 'desconectado', bluetooth: true });
      await porta.conectarBluetooth();
      expect(porta.estado).toEqual({ tipo: 'desconectado', bluetooth: true });

      const falha = setup({
        requestMIDIAccess: undefined,
        bluetooth: { requestDevice: () => Promise.reject(new Error('GATT')) },
      }).porta;
      falha.abrir();
      await falha.conectarBluetooth();
      expect(falha.estado).toEqual({ tipo: 'desconectado', bluetooth: true, falhou: true });
    });
  });
});
