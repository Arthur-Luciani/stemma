import type { Rudiment } from '../api/types';
import { makeRudiments } from '../test/fixtures';
import {
  barsPlayed,
  graceOffset,
  notesPlayed,
  planAttempt,
  positionAt,
  GRACE_MAX_S,
} from './schedule';

const rud = (n: number): Rudiment => {
  const r = makeRudiments().find((x) => x.n === n);
  if (!r) throw new Error(`rudimento ${String(n)}`);
  return r;
};
const PARADIDDLE = 16;
const FLAM = 20;
const DRAG = 31;
const FIVE_STROKE = 7;

const close = (a: number[], b: number[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((v, i) => {
    expect(v).toBeCloseTo(b[i] ?? NaN, 9);
  });
};

describe('agenda da tentativa (#293)', () => {
  it('a 60 BPM, cada tempo dura 1 s e a contagem são os 4 tempos antes do primeiro', () => {
    const plan = planAttempt(rud(PARADIDDLE), 60, 4);
    close(
      plan.countIn.map((s) => s.t),
      [-4, -3, -2, -1],
    );
    expect(plan.countIn.map((s) => s.tipo)).toEqual(['cliqueForte', 'clique', 'clique', 'clique']);
    expect(plan.clicks).toHaveLength(16);
    expect(plan.clicks[4]).toEqual({ t: 4, tipo: 'cliqueForte' });
    expect(plan.clicks[5]?.tipo).toBe('clique');
    expect(plan.durationS).toBeCloseTo(16);
  });

  it('o compasso da contagem toca o rudimento, emendando no primeiro compasso', () => {
    const plan = planAttempt(rud(PARADIDDLE), 60, 1);
    // Um compasso de semicolcheias antes do primeiro tempo, igual ao primeiro compasso.
    expect(plan.countInNotes).toHaveLength(16);
    expect(plan.countInNotes[0]?.t).toBeCloseTo(-4);
    expect(plan.countInNotes.at(-1)?.t).toBeCloseTo(-0.25);
    expect(plan.countInNotes.map((s) => s.tipo)).toEqual(plan.notes.map((s) => s.tipo));
    // Não conta nota.
    expect(plan.mainTimes).toHaveLength(16);
    expect(plan.mainTimes[0]).toBe(0);
  });

  it('no preparo, o enfeite do flam também sai antes da principal', () => {
    const plan = planAttempt(rud(FLAM), 60, 1);
    const go = graceOffset(plan.slotS);
    const primeiro = plan.countInNotes.slice(0, 2);
    expect(primeiro[0]).toMatchObject({ tipo: 'enfeite' });
    expect(primeiro[0]?.t).toBeCloseTo(-4 - go);
    expect(primeiro[1]?.t).toBeCloseTo(-4);
    expect(plan.countInNotes.every((s) => s.t < 0)).toBe(true);
  });

  it('o paradiddle em semicolcheias: uma nota por casa, acento no R de cada metade', () => {
    const plan = planAttempt(rud(PARADIDDLE), 120, 1);
    // 120 BPM: tempo de 0,5 s, semicolcheia de 0,125 s; 1 compasso = 16 notas.
    expect(plan.slotS).toBeCloseTo(0.125);
    close(plan.mainTimes.slice(0, 5), [0, 0.125, 0.25, 0.375, 0.5]);
    expect(plan.notes.slice(0, 8).map((s) => s.tipo)).toEqual([
      'acento',
      'toque',
      'toque',
      'toque',
      'acento',
      'toque',
      'toque',
      'toque',
    ]);
    expect(plan.mainTimes).toHaveLength(16);
  });

  it('o instante de cada nota segue t = (r · tempos + pos / grade) · 60 / BPM', () => {
    const r = rud(FIVE_STROKE);
    const bpm = 84;
    const plan = planAttempt(r, bpm, 2);
    const expected: number[] = [];
    for (let rep = 0; rep < 4; rep++) {
      for (const n of r.notas) expected.push(((rep * r.tempos + n.pos / r.grade) * 60) / bpm);
    }
    close(plan.mainTimes, expected);
  });

  it('o enfeite do flam sai 30 ms antes da principal num andamento lento', () => {
    const plan = planAttempt(rud(FLAM), 60, 1);
    // Flam: grade 1 (uma nota por tempo, a casa tem 1 s); 22% de 1 s passa de 30 ms.
    expect(graceOffset(plan.slotS)).toBe(GRACE_MAX_S);
    const [grace, main] = plan.notes;
    expect(grace?.tipo).toBe('enfeite');
    expect(main?.tipo).toBe('toque');
    expect(grace?.t).toBeCloseTo(-0.03);
    expect(plan.notes[2]?.t).toBeCloseTo(1 - 0.03);
  });

  it('num andamento alto o enfeite encolhe para 22% da casa', () => {
    // Paradiddle a 160 BPM: casa de 93,75 ms; 22% é 20,6 ms.
    const plan = planAttempt(rud(PARADIDDLE), 160, 1);
    expect(graceOffset(plan.slotS)).toBeCloseTo(0.22 * (60 / 160 / 4));
  });

  it('o drag tem dois enfeites, colados um no outro antes da principal', () => {
    const plan = planAttempt(rud(DRAG), 60, 1);
    const [g1, g2, main] = plan.notes;
    expect([g1?.tipo, g2?.tipo, main?.tipo]).toEqual(['enfeite', 'enfeite', 'toque']);
    expect(g1?.t).toBeCloseTo(-0.06);
    expect(g2?.t).toBeCloseTo(-0.03);
    expect(main?.t).toBeCloseTo(0);
  });

  it('o ciclo repete até o fim do último compasso, mesmo sem fechar junto', () => {
    // Five Stroke Roll: ciclo de 2 tempos; 1 compasso = 2 ciclos, 3 compassos = 6.
    const r = rud(FIVE_STROKE);
    expect(planAttempt(r, 80, 3).mainTimes).toHaveLength(r.notas.length * 6);
    // Um ciclo de 6 tempos (Seventeen Stroke Roll) em 1 compasso: só os 4 primeiros tempos.
    const long = rud(15);
    const plan = planAttempt(long, 80, 1);
    const inFour = long.notas.filter((n) => n.pos < 4 * long.grade).length;
    expect(plan.mainTimes).toHaveLength(inFour);
    expect(Math.max(...plan.mainTimes)).toBeLessThan(plan.durationS);
  });

  it('a posição sai do relógio: contagem, compasso, tempo e casa', () => {
    const plan = planAttempt(rud(PARADIDDLE), 60, 4);
    expect(positionAt(plan, -4.5).countBeat).toBe(-1);
    expect(positionAt(plan, -4).countBeat).toBe(0);
    expect(positionAt(plan, -1.2)).toMatchObject({ phase: 'count', countBeat: 2, slot: -1 });
    expect(positionAt(plan, 0)).toMatchObject({ phase: 'play', bar: 0, beat: 0, slot: 0 });
    expect(positionAt(plan, 5.3)).toMatchObject({ phase: 'play', bar: 1, beat: 1, slot: 21 });
    expect(positionAt(plan, 15.99)).toMatchObject({ bar: 3, beat: 3, slot: 63 });
    expect(positionAt(plan, 16).phase).toBe('end');
  });

  it('notas e compassos tocados até um instante (Parar e ver)', () => {
    const plan = planAttempt(rud(PARADIDDLE), 60, 4);
    expect(notesPlayed(plan, -0.5)).toBe(0);
    expect(notesPlayed(plan, 0)).toBe(1);
    expect(notesPlayed(plan, 1.9)).toBe(8);
    expect(barsPlayed(plan, 0)).toBe(0);
    expect(barsPlayed(plan, 0.1)).toBe(1);
    expect(barsPlayed(plan, 4)).toBe(1);
    expect(barsPlayed(plan, 4.01)).toBe(2);
    expect(barsPlayed(plan, 99)).toBe(4);
  });
});
