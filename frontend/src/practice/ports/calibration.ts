import type { SoundSchedule } from '../types';
import type { Latency, CalibrationPlan } from './types';

/**
 * A calibração (#294, ADR 0039): tocar junto com alguns cliques e medir quanto as batidas chegam
 * depois deles. O atraso típico (mediana) é o que a porta desconta; o desvio diz quanto ele varia.
 */

/** Andamento dos cliques da calibração: devagar, para cada batida casar com um clique só. */
export const CALIB_BPM = 80;
/** Um compasso de contagem antes de medir. */
export const CALIB_COUNT_IN = 4;
/** Cliques medidos. */
export const CALIB_CLICKS = 12;
/** Batidas que precisam casar com um clique para a medida valer. */
export const CALIB_MIN_HITS = 8;
/** Acima disto (ms) o atraso varia demais: a tela sugere medir de novo. */
export const HIGH_SPREAD = 25;

/** O plano padrão (MIDI): um compasso de contagem e 12 cliques medidos, a 80 BPM. */
export function defaultPlan(): CalibrationPlan {
  const beatS = 60 / CALIB_BPM;
  return {
    bpm: CALIB_BPM,
    leadS: 0.15,
    tailS: 0.6 * beatS,
    steps: Array.from({ length: CALIB_COUNT_IN + CALIB_CLICKS }, (_, k) => ({
      beat: k,
      kind: k % CALIB_COUNT_IN === 0 ? ('strongClick' as const) : ('click' as const),
      phase: k < CALIB_COUNT_IN ? ('count' as const) : ('measure' as const),
      measure: k >= CALIB_COUNT_IN,
    })),
  };
}

export class CalibrationError extends Error {
  constructor(
    readonly found: number,
    readonly clicks: number,
  ) {
    super(`Só ${String(found)} de ${String(clicks)} batidas casaram com o clique.`);
    this.name = 'CalibrationError';
  }
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

function stdDev(v: number[]): number {
  if (v.length < 2) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}

/** Os cliques de uma agenda, em ms. */
export function scheduledClicks(soundSchedule: SoundSchedule): number[] {
  return soundSchedule.sounds
    .filter((s) => s.kind === 'click' || s.kind === 'strongClick')
    .map((s) => s.t)
    .sort((a, b) => a - b);
}

/**
 * Casa cada clique com a batida mais perto ainda livre, dentro de meio intervalo entre cliques
 * para cada lado, e mede o atraso. `null` se menos de `minHits` batidas casaram.
 *
 * @param hits instantes das batidas sem latência descontada, em ms no relógio do contexto
 * @param clicks instantes dos cliques, em ms no mesmo relógio
 */
export function measureLatency(
  hits: readonly number[],
  clicks: readonly number[],
  minHits = CALIB_MIN_HITS,
): Latency | null {
  if (clicks.length === 0) return null;
  let interval = Infinity;
  for (let i = 1; i < clicks.length; i++) {
    interval = Math.min(interval, (clicks[i] ?? 0) - (clicks[i - 1] ?? 0));
  }
  const tolerance = Number.isFinite(interval) ? interval / 2 : 250;
  const used = new Set<number>();
  const delays: number[] = [];
  for (const c of clicks) {
    let best = -1;
    let bestD = Infinity;
    hits.forEach((b, i) => {
      const d = b - c;
      if (!used.has(i) && Math.abs(d) < tolerance && Math.abs(d) < Math.abs(bestD)) {
        best = i;
        bestD = d;
      }
    });
    if (best >= 0) {
      used.add(best);
      delays.push(bestD);
    }
  }
  if (delays.length < Math.min(minHits, clicks.length)) return null;
  return {
    ms: Math.round(median(delays)),
    spread: Math.round(stdDev(delays) * 10) / 10,
    hits: delays.length,
    clicks: clicks.length,
  };
}
