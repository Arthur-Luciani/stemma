import { FakeDrum } from '../test/midi';
import { DrumMidiOutput } from './DrumMidiOutput';
import { MidiConnection } from './MidiConnection';
import type { DueSound } from './SoundScheduler';

const due = (i: number, at: number, midi: string): DueSound => ({
  i,
  at,
  sound: { t_ms: at - 5000, kind: 'click', strong: true, count_in: false, midi },
});

async function setup() {
  const drum = new FakeDrum();
  const clock = { now: 5000 };
  const now = () => clock.now;
  const connection = new MidiConnection(() => ({ bluetooth: drum.bluetooth, now }));
  await connection.connect();
  return { drum, clock, connection, output: new DrumMidiOutput(connection, now) };
}

describe('o som pela bateria (#333)', () => {
  it('manda os bytes do plano e registra a hora planejada, a chamada e o fim da escrita', async () => {
    const { drum, clock, output } = await setup();
    drum.onWrite = () => {
      clock.now += 12;
      return Promise.resolve();
    };
    clock.now = 5001;
    await output.play([due(7, 5000, '99 39 7F')]);
    expect(drum.received).toEqual([[0x99, 0x39, 0x7f]]);
    expect(output.sent).toEqual([{ i: 7, planned_ms: 5000, called_ms: 5001, done_ms: 5013 }]);
  });

  it('o clique e a nota do mesmo instante vão juntos, num pacote só', async () => {
    const { drum, output } = await setup();
    await output.play([due(0, 5000, '99 39 7F'), due(1, 5000, '99 34 46')]);
    expect(drum.packets).toHaveLength(1);
    expect(drum.received).toEqual([
      [0x99, 0x39, 0x7f],
      [0x99, 0x34, 0x46],
    ]);
    expect(output.sent.map((s) => s.i)).toEqual([0, 1]);
  });

  it('uma escrita que falha fica no registro sem o fim, e não derruba a tentativa', async () => {
    const { drum, output } = await setup();
    drum.onWrite = () => Promise.reject(new Error('GATT ocupado'));
    await expect(output.play([due(3, 5000, '99 39 7F')])).resolves.toBeUndefined();
    expect(output.sent).toEqual([{ i: 3, planned_ms: 5000, called_ms: 5000 }]);
  });
});
