import type { Rudiment } from '../api/types';
import type { TipoDeSom } from './types';

/**
 * A agenda da tentativa (ADR 0039, "A tentativa"), em funções puras: quando sai cada clique e cada
 * som do rudimento, contados em segundos a partir do primeiro tempo depois da contagem (a contagem
 * fica nos negativos). O motor (`AttemptEngine`) só soma o instante do primeiro tempo no relógio
 * do `AudioContext`.
 */

/** Compasso de 4 tempos: a duração conta em compassos de 4/4. */
export const BEATS_PER_BAR = 4;
/** A contagem: um compasso de clique, sempre ligada. */
export const COUNT_IN_BEATS = BEATS_PER_BAR;
/** O enfeite sai até 30 ms antes da principal… */
export const GRACE_MAX_S = 0.03;
/** …ou 22% do espaço da grade, o que for menor (num andamento alto ele não encosta na anterior). */
export const GRACE_FRACTION = 0.22;
/** Com menos notas que isto, a tentativa não tem resultado. */
export const MIN_NOTES = 8;

export interface PlannedSound {
  /** s a partir do primeiro tempo (negativo na contagem e no enfeite da primeira nota). */
  t: number;
  tipo: TipoDeSom;
}

export interface AttemptPlan {
  bpm: number;
  bars: number;
  /** Casas da grade por tempo (do rudimento). */
  grade: number;
  /** s de um tempo. */
  beatS: number;
  /** s de uma casa da grade. */
  slotS: number;
  /** s de um compasso. */
  barS: number;
  /** Casas da tentativa inteira: `bars × 4 × grade`. */
  totalSlots: number;
  /** s do primeiro tempo ao fim do último compasso. */
  durationS: number;
  /** Os 4 cliques da contagem, o primeiro forte. */
  countIn: PlannedSound[];
  /**
   * O som do rudimento no compasso da contagem, para entrar no ritmo: o ciclo corre para trás a
   * partir do primeiro tempo, emendando no primeiro compasso. Não conta nota nem vai para a análise.
   */
  countInNotes: PlannedSound[];
  /** Um clique por tempo; o tempo 1 de cada compasso é forte. */
  clicks: PlannedSound[];
  /** O som do rudimento, em ordem de tempo (o enfeite vem antes da principal). */
  notes: PlannedSound[];
  /** O instante (s) de cada nota principal, em ordem: conta as notas tocadas. */
  mainTimes: number[];
}

/** Quanto antes da principal sai cada enfeite (s). */
export function graceOffset(slotS: number): number {
  return Math.min(GRACE_MAX_S, GRACE_FRACTION * slotS);
}

/**
 * Monta a agenda de `bars` compassos do rudimento no andamento. O ciclo se repete até o fim do
 * último compasso, mesmo que não feche junto com ele (o resto do ciclo fica de fora).
 */
export function planAttempt(rudiment: Rudiment, bpm: number, bars: number): AttemptPlan {
  const beatS = 60 / bpm;
  const slotS = beatS / rudiment.grade;
  const barS = beatS * BEATS_PER_BAR;
  const totalSlots = Math.max(1, bars) * BEATS_PER_BAR * rudiment.grade;
  const cycle = rudiment.grade * rudiment.tempos;
  const byPos = new Map(rudiment.notas.map((n) => [n.pos, n]));
  const go = graceOffset(slotS);

  const countIn: PlannedSound[] = [];
  for (let i = 0; i < COUNT_IN_BEATS; i++) {
    countIn.push({ t: (i - COUNT_IN_BEATS) * beatS, tipo: i === 0 ? 'cliqueForte' : 'clique' });
  }

  const clicks: PlannedSound[] = [];
  const beats = Math.max(1, bars) * BEATS_PER_BAR;
  for (let b = 0; b < beats; b++) {
    clicks.push({ t: b * beatS, tipo: b % BEATS_PER_BAR === 0 ? 'cliqueForte' : 'clique' });
  }

  /** A nota da casa `k` (negativa na contagem) e o enfeite antes dela; o instante da principal. */
  const noteAt = (k: number, into: PlannedSound[]): number | null => {
    const note = byPos.get(((k % cycle) + cycle) % cycle);
    if (!note) return null;
    const t = k * slotS;
    const n = note.enfeite?.n ?? 0;
    for (let g = 0; g < n; g++) into.push({ t: t - go * (n - g), tipo: 'enfeite' });
    into.push({ t, tipo: note.acento ? 'acento' : 'toque' });
    return t;
  };

  const countInNotes: PlannedSound[] = [];
  for (let k = -COUNT_IN_BEATS * rudiment.grade; k < 0; k++) noteAt(k, countInNotes);

  const notes: PlannedSound[] = [];
  const mainTimes: number[] = [];
  for (let k = 0; k < totalSlots; k++) {
    const t = noteAt(k, notes);
    if (t !== null) mainTimes.push(t);
  }

  return {
    bpm,
    bars: Math.max(1, bars),
    grade: rudiment.grade,
    beatS,
    slotS,
    barS,
    totalSlots,
    durationS: totalSlots * slotS,
    countIn,
    countInNotes,
    clicks,
    notes,
    mainTimes,
  };
}

/** Onde a tentativa está num instante (s a partir do primeiro tempo). */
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

export function positionAt(plan: AttemptPlan, elapsedS: number): AttemptPosition {
  if (elapsedS < 0) {
    // Antes do primeiro clique da contagem (a folga do toque em Tocar), nenhum tempo acende.
    const n = COUNT_IN_BEATS + Math.floor(elapsedS / plan.beatS + 1e-9);
    const countBeat = n < 0 ? -1 : Math.min(COUNT_IN_BEATS - 1, n);
    return { phase: 'count', countBeat, bar: -1, beat: -1, slot: -1 };
  }
  const slot = Math.floor(elapsedS / plan.slotS + 1e-9);
  if (slot >= plan.totalSlots) {
    return {
      phase: 'end',
      countBeat: -1,
      bar: plan.bars - 1,
      beat: BEATS_PER_BAR - 1,
      slot: plan.totalSlots - 1,
    };
  }
  const beatIndex = Math.floor(slot / plan.grade);
  return {
    phase: 'play',
    countBeat: -1,
    bar: Math.floor(beatIndex / BEATS_PER_BAR),
    beat: beatIndex % BEATS_PER_BAR,
    slot,
  };
}

/** Notas principais que já saíram até o instante (a da casa da vez conta). */
export function notesPlayed(plan: AttemptPlan, elapsedS: number): number {
  let n = 0;
  for (const t of plan.mainTimes) {
    if (t > elapsedS + 1e-9) break;
    n += 1;
  }
  return n;
}

/** Compassos começados até o instante: o interrompido conta (como no protótipo). */
export function barsPlayed(plan: AttemptPlan, elapsedS: number): number {
  if (elapsedS <= 0) return 0;
  return Math.min(plan.bars, Math.ceil(elapsedS / plan.barS - 1e-9));
}
