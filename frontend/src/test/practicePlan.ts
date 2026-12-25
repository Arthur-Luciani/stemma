import type { CalibrationPlan, PlannedSound, PracticePlan, Rudiment } from '../api/types';
import { makeRudiments } from './fixtures';

export const rudimentByNumber = (n: number): Rudiment => {
  const r = makeRudiments().find((x) => x.n === n);
  if (!r) throw new Error(`rudimento ${String(n)}`);
  return r;
};

/**
 * Uma sequência como o `POST /api/practice/plans` devolve (o `SequenceBuilder` do PC): a contagem
 * com o rudimento de preparo, e o ciclo até o fim do último compasso. Com `drum`, cada som leva os
 * bytes da TD-07: 57 no clique, 52 no rudimento.
 */
export function makePlan(
  rudiment: Rudiment,
  bpm: number,
  bars: number,
  { drum = false }: { drum?: boolean } = {},
): PracticePlan {
  const beat = 60000 / bpm;
  const slot = beat / rudiment.grid;
  const lead = Math.min(30, 0.22 * slot);
  const cycle = rudiment.grid * rudiment.beats;
  const sounds: PlannedSound[] = [];
  const notes: PracticePlan['notes'] = [];
  const add = (t_ms: number, kind: PlannedSound['kind'], strong: boolean, count_in: boolean) => {
    const midi = `99 ${kind === 'click' ? '39' : '34'} ${strong ? '7F' : '46'}`;
    sounds.push({ t_ms, kind, strong, count_in, ...(drum ? { midi } : {}) });
  };
  for (let b = -4; b < bars * 4; b++) add(b * beat, 'click', b % 4 === 0, b < 0);
  for (let k = -4 * rudiment.grid; k < bars * 4 * rudiment.grid; k++) {
    const note = rudiment.notes.find((n) => n.pos === ((k % cycle) + cycle) % cycle);
    if (!note) continue;
    const t = k * slot;
    for (let g = note.grace?.n ?? 0; g > 0; g--) add(t - lead * g, 'grace', false, k < 0);
    add(t, 'rudiment', note.accent, k < 0);
    if (k >= 0) notes.push({ k, t_ms: t, hand: note.hand, accent: note.accent });
  }
  sounds.sort((a, b) => a.t_ms - b.t_ms);
  return {
    plan_id: '7a5f3c1e-0000-4000-8000-000000000333',
    bpm,
    slot_ms: slot,
    sounds,
    notes,
  };
}

/** Do clique ao clique da rodada do microfone: 2 tempos a 70 BPM (ms). */
export const CALIBRATION_GAP_MS = (2 * 60000) / 70;
/** Do clique ao clique da rodada da bateria: 1 tempo a 80 BPM (ms). */
export const CALIBRATION_BEAT_MS = 750;
/** Quantos cliques da rodada da bateria são só para ouvir. */
export const LISTEN_CLICKS = 4;

/**
 * A rodada da calibração como o `GET /api/practice/calibrations/plan` devolve. Na bateria, 16
 * cliques, e as 12 batidas junto com os últimos; no microfone, 13, e as 12 batidas no meio deles.
 */
export function makeCalibrationPlan({ drum = false }: { drum?: boolean } = {}): CalibrationPlan {
  if (drum) {
    return {
      sounds: Array.from({ length: LISTEN_CLICKS + 12 }, (_, i) => ({
        t_ms: i * CALIBRATION_BEAT_MS,
        kind: 'click',
        strong: true,
        count_in: i < LISTEN_CLICKS,
        midi: '99 35 7F',
      })),
      tap_on: 'click',
      taps: Array.from({ length: 12 }, (_, i) => (LISTEN_CLICKS + i) * CALIBRATION_BEAT_MS),
    };
  }
  return {
    sounds: Array.from({ length: 13 }, (_, i) => ({
      t_ms: i * CALIBRATION_GAP_MS,
      kind: 'click',
      strong: i % 2 === 0,
      count_in: false,
    })),
    tap_on: 'gap',
    taps: Array.from({ length: 12 }, (_, i) => (i + 0.5) * CALIBRATION_GAP_MS),
  };
}
