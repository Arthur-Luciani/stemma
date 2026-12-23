import { FakeAudioContext } from '../../test/audio';
import { FakeDrum } from '../../test/midi';
import { MidiConnection } from '../MidiConnection';
import type { Hit } from '../types';
import { CalibrationError } from './calibration';
import { MidiPort } from './midi';

/** Um contexto cujo som do instante 0 sai em 1000 ms de performance.now(). */
function fakeClock() {
  const ctx = Object.assign(new FakeAudioContext(), {
    getOutputTimestamp: () => ({ contextTime: 1, performanceTime: 2000 }),
  });
  return ctx as unknown as AudioContext;
}

async function setup() {
  const drum = new FakeDrum();
  const now = () => 0;
  const connection = new MidiConnection(() => ({ bluetooth: drum.bluetooth, now }));
  await connection.connect();
  const port = new MidiPort(connection, now);
  const hits: Hit[] = [];
  port.onHit((b) => hits.push(b));
  return { port, drum, hits };
}

describe('porta MIDI (#294), a ponte até a #333', () => {
  it('declara o que mede', async () => {
    const { port } = await setup();
    expect(port.measures).toEqual({
      time: 'measured',
      accent: 'measured',
      whereHit: true,
      hand: false,
    });
  });

  it('cada nota vira uma batida no relógio do áudio, com a força e sem a peça', async () => {
    const { port, drum, hits } = await setup();
    // Antes de iniciar, nada vira batida.
    drum.hit(38, 100, 2100);
    expect(hits).toEqual([]);

    await port.start(fakeClock());
    drum.hit(38, 127, 2250);
    drum.hit(50, 64, 2500);
    // Nota solta (velocity 0 e nota desligada) não é batida.
    drum.hit(38, 0, 2700);
    drum.send([0x89, 38, 64], 2710);
    expect(hits).toEqual([
      { t: 1250, force: 1, source: 'midi' },
      { t: 1500, force: 64 / 127, source: 'midi' },
    ]);

    port.stop();
    drum.hit(38, 100, 2900);
    expect(hits).toHaveLength(2);
  });

  it('as duas notas de um flam chegam como duas batidas', async () => {
    const { port, drum, hits } = await setup();
    await port.start(fakeClock());
    drum.packet([0x80, 0x8a, 0x99, 38, 40, 0x9e, 38, 115], 3000);
    expect(hits.map((b) => b.t)).toEqual([1980, 2000]);
    expect(hits.map((b) => Math.round((b.force ?? 0) * 127))).toEqual([40, 115]);
  });

  it('a calibração mede o atraso e a porta passa a descontá-lo', async () => {
    const { port, drum, hits } = await setup();
    await port.start(fakeClock());
    const clicks = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);
    // Cada batida chega 32 ms depois do clique (performance = contexto + 1000).
    for (const c of clicks) drum.hit(38, 100, c + 1000 + 32);
    const lat = await port.calibrate({ sounds: clicks.map((t) => ({ t, kind: 'click' })) });
    expect(lat).toMatchObject({ ms: 32, spread: 0, hits: 12, clicks: 12 });
    expect(port.latency?.ms).toBe(32);

    hits.length = 0;
    await port.start(fakeClock());
    drum.hit(38, 100, 5032);
    expect(hits[0]?.t).toBe(4000);
  });

  it('a calibração sem batidas suficientes rejeita dizendo quantas casaram', async () => {
    const { port, drum } = await setup();
    await port.start(fakeClock());
    const clicks = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);
    for (const c of clicks.slice(0, 3)) drum.hit(38, 100, c + 1000 + 20);
    const err = await port
      .calibrate({ sounds: clicks.map((t) => ({ t, kind: 'click' })) })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CalibrationError);
    expect(err).toMatchObject({ found: 3, clicks: 12 });
    expect(port.latency).toBeNull();
  });
});
