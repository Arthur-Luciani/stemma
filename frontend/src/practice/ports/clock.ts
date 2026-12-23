import type { ClockReading } from '../../api/types';

/**
 * O som do instante `context` sai no alto-falante no instante `performance`: é o par de
 * `getOutputTimestamp()`, que diz o que se ouve agora.
 */
interface ClockPair {
  /** s, no relógio do `AudioContext`. */
  context: number;
  /** ms, no relógio de `performance.now()`. */
  performance: number;
}

/**
 * Um par do relógio agora. Sem `getOutputTimestamp` (ou antes de o áudio começar a sair), estima
 * pelo atraso de saída que o contexto declara.
 */
function sampleClock(ctx: AudioContext, nowMs: number): ClockPair {
  const out = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (out?.contextTime && out.performanceTime && out.contextTime > 0 && out.performanceTime > 0) {
    return { context: out.contextTime, performance: out.performanceTime };
  }
  const output = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return { context: ctx.currentTime, performance: nowMs + output * 1000 };
}

/**
 * Os dois relógios lidos juntos, como o bruto da tentativa leva (#333): com eles o PC sabe quanto o
 * som demorou para sair. Sem conta nenhuma aqui.
 */
export function readClock(ctx: AudioContext, nowMs: number): ClockReading {
  const out = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  return {
    perf_ms: nowMs,
    ctx_s: ctx.currentTime,
    // Zerados antes de o áudio começar a sair: é como não ter o par.
    ...(out?.contextTime && out.performanceTime
      ? { out_ctx_s: out.contextTime, out_perf_ms: out.performanceTime }
      : {}),
    output_latency_s: ctx.outputLatency || 0,
    base_latency_s: ctx.baseLatency || 0,
  };
}

/** O atraso de saída que se aceita descontar (s): acima disto a leitura do navegador é ruim. */
export const MAX_OUTPUT_DELAY_S = 1;

/**
 * O instante do contexto (s) cujo som sai no alto-falante agora (`nowMs`, ms de
 * `performance.now()`). A tela que acende no tempo usa este, e não `currentTime`, que é quando o
 * som é entregue (no celular, 100 ms ou mais antes de soar). Fica entre `currentTime − MAX_OUTPUT_DELAY_S` e `currentTime`.
 */
export function heardTime(ctx: AudioContext, nowMs: number): number {
  const now = ctx.currentTime;
  const pair = sampleClock(ctx, nowMs);
  const heard = pair.context + (nowMs - pair.performance) / 1000;
  return Math.min(now, Math.max(now - MAX_OUTPUT_DELAY_S, heard));
}
