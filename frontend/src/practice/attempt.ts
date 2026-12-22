import type { PracticeAttemptCreate, PracticeHit } from '../api/types';
import type { Hit, Attempt } from './types';

/**
 * A tentativa do jeito que o PC recebe (`POST /api/practice/attempts`, #295). A batida vai só com o
 * que a porta mediu: campo ausente continua ausente. A origem já está na entrada da tentativa.
 */
export function attemptBody(t: Attempt): PracticeAttemptCreate {
  return {
    rudiment: t.rudiment,
    bpm: t.bpm,
    input: t.input,
    bars_requested: t.requestedBars,
    bars_played: Math.max(1, t.playedBars),
    played_ms: t.playedMs,
    t0_ms: t.t0,
    ...(t.latency !== undefined ? { latency_ms: t.latency } : {}),
    audio_output: t.output,
    hits: t.hits.map(hit),
  };
}

function hit(b: Hit): PracticeHit {
  return {
    t: b.t,
    ...(b.force !== undefined ? { force: b.force } : {}),
    ...(b.piece !== undefined ? { piece: b.piece } : {}),
    ...(b.zone !== undefined ? { zone: b.zone } : {}),
  };
}
