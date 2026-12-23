import { FakeAudioContext } from '../../test/audio';
import { FakeDrum } from '../../test/midi';
import { MidiConnection } from '../MidiConnection';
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
  return { port, drum };
}

describe('porta MIDI (#294), a ponte até a #334', () => {
  it('declara o que mede', async () => {
    const { port } = await setup();
    expect(port.measures).toEqual({
      time: 'measured',
      accent: 'measured',
      whereHit: true,
      hand: false,
    });
  });

  it('a calibração mede o atraso no relógio do áudio', async () => {
    const { port, drum } = await setup();
    // Antes de iniciar, nada conta.
    drum.hit(38, 100, 2032);
    await port.start(fakeClock());
    const clicks = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);
    // Cada batida chega 32 ms depois do clique (performance = contexto + 1000).
    for (const c of clicks) drum.hit(38, 100, c + 1000 + 32);
    const lat = await port.calibrate({ sounds: clicks.map((t) => ({ t, kind: 'click' })) });
    expect(lat).toMatchObject({ ms: 32, spread: 0, hits: 12, clicks: 12 });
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
  });
});
