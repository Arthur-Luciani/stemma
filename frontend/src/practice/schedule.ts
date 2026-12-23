import type { PlannedNote } from '../api/types';

/**
 * Onde a tentativa está, em funções puras: os sons e as notas vêm prontos do PC (#327), e aqui só
 * se conta o tempo. Tudo em ms desde o primeiro tempo depois da contagem (ela fica nos negativos).
 */

/** Compasso de 4 tempos: a duração conta em compassos de 4/4. */
export const BEATS_PER_BAR = 4;
/** A contagem: um compasso antes do primeiro tempo. */
export const COUNT_IN_BEATS = BEATS_PER_BAR;
/** Com menos notas que isto, a tentativa não tem resultado. */
export const MIN_NOTES = 8;

export interface AttemptGrid {
  bars: number;
  /** Casas da grade por tempo (do rudimento). */
  grid: number;
  /** ms de um tempo. */
  beatMs: number;
  /** ms de uma casa da grade. */
  slotMs: number;
  /** Casas da tentativa inteira: `bars × 4 × grid`. */
  totalSlots: number;
  /** ms do primeiro tempo ao fim do último compasso. */
  durationMs: number;
}

/** A grade da tentativa, pela casa que o plano do PC diz (`slot_ms`). */
export function attemptGrid(slotMs: number, grid: number, bars: number): AttemptGrid {
  const totalSlots = bars * BEATS_PER_BAR * grid;
  return {
    bars,
    grid,
    beatMs: slotMs * grid,
    slotMs,
    totalSlots,
    durationMs: totalSlots * slotMs,
  };
}

/** Onde a tentativa está num instante. */
export interface AttemptPosition {
  phase: 'count' | 'play' | 'end';
  /** 0–3 na contagem; −1 fora dela. */
  countBeat: number;
  /** Compasso da vez (0 = o primeiro); −1 na contagem. */
  bar: number;
  /** Tempo da vez no compasso (0–3); −1 na contagem. */
  beat: number;
  /** Casa da grade da vez na tentativa inteira (0 a `totalSlots − 1`); −1 na contagem. */
  slot: number;
}

export function positionAt(g: AttemptGrid, elapsedMs: number): AttemptPosition {
  if (elapsedMs < 0) {
    // Antes do primeiro clique da contagem (a folga do toque em Tocar), nenhum tempo acende.
    const n = COUNT_IN_BEATS + Math.floor(elapsedMs / g.beatMs + 1e-9);
    const countBeat = n < 0 ? -1 : Math.min(COUNT_IN_BEATS - 1, n);
    return { phase: 'count', countBeat, bar: -1, beat: -1, slot: -1 };
  }
  const slot = Math.floor(elapsedMs / g.slotMs + 1e-9);
  if (slot >= g.totalSlots) {
    return {
      phase: 'end',
      countBeat: -1,
      bar: g.bars - 1,
      beat: BEATS_PER_BAR - 1,
      slot: g.totalSlots - 1,
    };
  }
  const beatIndex = Math.floor(slot / g.grid);
  return {
    phase: 'play',
    countBeat: -1,
    bar: Math.floor(beatIndex / BEATS_PER_BAR),
    beat: beatIndex % BEATS_PER_BAR,
    slot,
  };
}

/** O próximo instante em que a posição muda: um tempo da contagem ou uma casa da grade (ms). */
export function nextChangeMs(g: AttemptGrid, { phase, countBeat, slot }: AttemptPosition): number {
  return phase === 'count' ? (countBeat + 1 - COUNT_IN_BEATS) * g.beatMs : (slot + 1) * g.slotMs;
}

/** Notas principais que já saíram até o instante (a da casa da vez conta). */
export function notesPlayed(notes: readonly PlannedNote[], elapsedMs: number): number {
  let n = 0;
  for (const note of notes) {
    if (note.t_ms > elapsedMs + 1e-6) break;
    n += 1;
  }
  return n;
}
