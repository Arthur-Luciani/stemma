import { makePlan, rudimentByNumber } from '../test/practicePlan';
import { attemptGrid, nextChangeMs, notesPlayed, positionAt } from './schedule';

const PARADIDDLE = 16;

describe('onde a tentativa está (#293)', () => {
  // Paradiddle a 60 BPM: casas de 250 ms, 4 compassos.
  const g = attemptGrid(250, 4, 4);

  it('a grade sai da casa que o plano diz', () => {
    expect(g).toEqual({
      bars: 4,
      grid: 4,
      beatMs: 1000,
      slotMs: 250,
      totalSlots: 64,
      durationMs: 16_000,
    });
  });

  it('a posição sai do relógio: contagem, compasso, tempo e casa', () => {
    expect(positionAt(g, -4500).countBeat).toBe(-1);
    expect(positionAt(g, -4000).countBeat).toBe(0);
    expect(positionAt(g, -1200)).toMatchObject({ phase: 'count', countBeat: 2, slot: -1 });
    expect(positionAt(g, 0)).toMatchObject({ phase: 'play', bar: 0, beat: 0, slot: 0 });
    expect(positionAt(g, 5300)).toMatchObject({ phase: 'play', bar: 1, beat: 1, slot: 21 });
    expect(positionAt(g, 15_990)).toMatchObject({ bar: 3, beat: 3, slot: 63 });
    expect(positionAt(g, 16_000).phase).toBe('end');
  });

  it('a próxima mudança é o tempo seguinte da contagem, ou a casa seguinte', () => {
    expect(nextChangeMs(g, positionAt(g, -4500))).toBe(-4000);
    expect(nextChangeMs(g, positionAt(g, -1200))).toBe(-1000);
    expect(nextChangeMs(g, positionAt(g, 5300))).toBe(5500);
  });

  it('a casa quebrada pelo andamento não escapa no arredondamento', () => {
    // 82 BPM em semicolcheias: 182,926829… ms.
    const odd = attemptGrid(60000 / 82 / 4, 4, 2);
    for (let k = 0; k < odd.totalSlots; k++) {
      expect(positionAt(odd, (k * 60000) / 82 / 4).slot).toBe(k);
    }
  });

  it('notas tocadas até um instante (Parar e ver)', () => {
    const { notes } = makePlan(rudimentByNumber(PARADIDDLE), 60, 4);
    expect(notesPlayed(notes, -500)).toBe(0);
    expect(notesPlayed(notes, 0)).toBe(1);
    expect(notesPlayed(notes, 1900)).toBe(8);
    expect(notesPlayed(notes, 99_000)).toBe(64);
  });
});
