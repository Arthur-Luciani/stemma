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
 * O ajuste (0–3) que faz da batida mais próxima de `position` o Tempo 1 ("Aqui", #228); `null`
 * sem batidas.
 */
export function downbeatOffsetAt(grid: BeatGrid, position: number): number | null {
  const index = nearestBeatIndex(grid.times, position);
  return index === null ? null : wrapBeat(index - grid.phase);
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
