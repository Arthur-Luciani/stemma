import type { PracticeAttemptCreate, PracticeHit } from '../api/types';
import type { Batida, Tentativa } from './types';

/**
 * A tentativa do jeito que o PC recebe (`POST /api/practice/attempts`, #295). A batida vai só com o
 * que a porta mediu: campo ausente continua ausente. A origem já está na entrada da tentativa.
 */
export function attemptBody(t: Tentativa): PracticeAttemptCreate {
  return {
    rudiment: t.rudimento,
    bpm: t.bpm,
    input: t.entrada,
    bars_requested: t.compassosPedidos,
    bars_played: Math.max(1, t.compassosTocados),
    played_ms: t.tocadoMs,
    t0_ms: t.t0,
    ...(t.latencia !== undefined ? { latency_ms: t.latencia } : {}),
    audio_output: t.saida,
    hits: t.batidas.map(hit),
  };
}

function hit(b: Batida): PracticeHit {
  return {
    t: b.t,
    ...(b.forca !== undefined ? { forca: b.forca } : {}),
    ...(b.peca !== undefined ? { peca: b.peca } : {}),
    ...(b.zona !== undefined ? { zona: b.zona } : {}),
  };
}
