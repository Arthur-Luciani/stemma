/**
 * As batidas reais da música para o clique (#214, ADR 0034), em funções puras. O backend mede as
 * batidas uma vez (`times`, em segundos de música) e diz qual delas, módulo 4, abre o compasso.
 */

export const BEATS_PER_BAR = 4;

export interface BeatGrid {
  /** Instantes das batidas (s de música), em ordem crescente. */
  times: readonly number[];
  /** Qual batida, módulo 4, abre o compasso (recebe o acento). */
  phase: number;
  /** Ajuste manual do Tempo 1 (#228): quantas batidas (0–3) o acento anda além da fase. */
  offset?: number;
}

/** Índice da primeira batida depois de `time` (`times.length` se não há mais). */
export function firstBeatAfter(times: readonly number[], time: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] ?? Infinity) > time) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** `value` módulo 4, sempre em 0–3 (também para negativos). */
export function wrapBeat(value: number): number {
  return ((value % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR;
}

/**
 * A batida `index` abre o compasso? A fase medida mais o ajuste manual (`offset`, #228) dizem
 * qual, módulo 4. Vale para índices fora da lista: o acento é periódico.
 */
export function isDownbeat(index: number, phase: number, offset = 0): boolean {
  return wrapBeat(index - phase - offset) === 0;
}

/** O índice da batida mais próxima de `position` (empate: a anterior); `null` sem batidas. */
export function nearestBeatIndex(times: readonly number[], position: number): number | null {
  if (times.length === 0) return null;
  const next = firstBeatAfter(times, position);
  const before = next - 1;
  if (before < 0) return 0;
  if (next >= times.length) return times.length - 1;
  const gapBefore = position - (times[before] ?? 0);
  const gapAfter = (times[next] ?? 0) - position;
  return gapAfter < gapBefore ? next : before;
}

/**
 * Qual das 4 batidas do compasso (0–3) está soando em `position` (#249): a última batida que a
 * música já passou, contada a partir da fase **medida**, sem o ajuste do Tempo 1. É a tecla que
 * acende no Treino: as quatro ficam no lugar e só o Tempo 1 (a borda) anda com o ajuste. `null`
 * antes da primeira batida e depois da última (mais de 2 s sem batida).
 */
export function beatSlotAt(grid: BeatGrid, position: number): number | null {
  const next = firstBeatAfter(grid.times, position);
  const index = next - 1;
  const time = grid.times[index];
  if (time === undefined) return null;
  if (next >= grid.times.length && position - time > 2) return null;
  return wrapBeat(index - grid.phase);
}

/**
 * O espaçamento (s de música) entre as batidas perto de `position`: a mediana dos 4 intervalos ao
 * redor. É o que a contagem usa, para contar no andamento daquele ponto da música. `null` sem
 * batidas suficientes.
 */
export function beatPeriodAt(times: readonly number[], position: number): number | null {
  if (times.length < 2) return null;
  const next = Math.min(Math.max(firstBeatAfter(times, position), 2), times.length - 1);
  const from = Math.max(next - 3, 0);
  const gaps: number[] = [];
  for (let i = from + 1; i <= Math.min(from + 4, times.length - 1); i += 1) {
    const gap = (times[i] ?? 0) - (times[i - 1] ?? 0);
    if (gap > 0) gaps.push(gap);
  }
  if (gaps.length === 0) return null;
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  return gaps.length % 2 ? (gaps[mid] ?? null) : ((gaps[mid - 1] ?? 0) + (gaps[mid] ?? 0)) / 2;
}

export interface CountInPlan {
  /** Índice da próxima batida real `k` (a primeira ≥ posição); `times.length` se não há mais. */
  index: number;
  /** Distância (s de música) da posição até a batida `k` (0 se não há mais batidas). */
  lead: number;
  /** Período local (s de música) das batidas. */
  period: number;
  /** Acento de cada um dos 4 cliques, que são as batidas virtuais k−4 … k−1 da grade. */
  accents: boolean[];
}

/**
 * A contagem de 1 compasso como continuação do pulso (#251): os 4 cliques são as batidas
 * virtuais que antecedem a próxima batida real `k`, com os acentos da grade (`phase`/`offset`),
 * então a música entra no tempo seguinte ao último clique. `position` é onde ela vai começar.
 */
export function countInPlan(grid: BeatGrid, position: number): CountInPlan {
  const { times } = grid;
  const index = firstBeatAfter(times, position - 1e-9);
  const lead = Math.max((times[index] ?? position) - position, 0);
  const period = beatPeriodAt(times, position) ?? 0.5;
  const accents = Array.from({ length: BEATS_PER_BAR }, (_, j) =>
    isDownbeat(index - BEATS_PER_BAR + j, grid.phase, grid.offset),
  );
  return { index, lead, period, accents };
}
