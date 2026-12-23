import { FakeDrum } from '../test/midi';
import { HitRecorder } from './HitRecorder';
import { MidiConnection } from './MidiConnection';

async function setup() {
  const drum = new FakeDrum();
  const connection = new MidiConnection(() => ({ bluetooth: drum.bluetooth, now: () => 0 }));
  await connection.connect();
  return { drum, recorder: new HitRecorder(connection) };
}

describe('gravador das batidas (#332)', () => {
  it('guarda cada batida como chegou: a hora, os bytes e o carimbo', async () => {
    const { drum, recorder } = await setup();
    drum.hit(38, 90, 900);
    recorder.start();
    drum.packet([0x80, 0x8a, 0x99, 38, 40, 0x9e, 38, 110], 3000.25);
    // O pedal do chimbal e uma nota que ninguém conhece também: quem decide é o PC.
    drum.packet([0x81, 0x80, 0x99, 44, 80], 3100);
    drum.packet([0x81, 0x81, 0x90, 5, 1], 3101);
    expect(recorder.hits).toEqual([
      { perf_ms: 2980.25, midi: '99 26 28', packet_ms: 10 },
      { perf_ms: 3000.25, midi: '99 26 6E', packet_ms: 30 },
      { perf_ms: 3100, midi: '99 2C 50', packet_ms: 128 },
      { perf_ms: 3101, midi: '90 05 01', packet_ms: 129 },
    ]);
  });

  it('o que não é nota tocada fica de fora', async () => {
    const { drum, recorder } = await setup();
    recorder.start();
    drum.hit(38, 0, 10);
    drum.send([0x89, 38, 64], 11);
    drum.send([0xb9, 4, 90], 12);
    drum.send([0xc9, 11], 13);
    drum.send([0xf0, 0x41, 0x10, 0xf7], 14);
    expect(recorder.hits).toEqual([]);
  });

  it('parar mantém o que gravou, e começar de novo zera', async () => {
    const { drum, recorder } = await setup();
    const onHit = vi.fn();
    recorder.start(onHit);
    drum.hit(38, 90, 100);
    recorder.stop();
    drum.hit(38, 90, 200);
    expect(recorder.hits).toHaveLength(1);
    expect(onHit).toHaveBeenCalledTimes(1);
    recorder.start();
    expect(recorder.hits).toEqual([]);
  });
});
