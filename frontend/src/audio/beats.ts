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

/** A batida `index` abre o compasso? (Vale para índices fora da lista: o acento é periódico.) */
export function isDownbeat(index: number, phase: number): boolean {
  return (((index - phase) % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR === 0;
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
