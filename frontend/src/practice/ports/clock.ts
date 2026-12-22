/**
 * Conversão do relógio das batidas para o do áudio (#294). O MIDI carimba cada nota no relógio de
 * `performance.now()` (ms); o clique é agendado no relógio do `AudioContext` (s). O par de
 * `getOutputTimestamp()` diz que o som do instante `context` sai no alto-falante no instante
 * `performance`: com ele, uma batida vira o instante do som que se ouvia quando ela chegou, o
 * mesmo relógio da agenda. O que sobra (Bluetooth, módulo) é a latência que a calibração mede.
 */
export interface ClockPair {
  /** s, no relógio do `AudioContext`. */
  context: number;
  /** ms, no relógio de `performance.now()`. */
  performance: number;
}

/** Quantos pares guardar: com uma amostra a cada 200 ms, os últimos 10 s. */
export const MAX_PAIRS = 50;

/**
 * Um par do relógio agora. Sem `getOutputTimestamp` (ou antes de o áudio começar a sair), estima
 * pelo atraso de saída que o contexto declara.
 */
export function sampleClock(ctx: AudioContext, nowMs: number): ClockPair {
  const out = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (out?.contextTime && out.performanceTime && out.contextTime > 0 && out.performanceTime > 0) {
    return { context: out.contextTime, performance: out.performanceTime };
  }
  const output = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return { context: ctx.currentTime, performance: nowMs + output * 1000 };
}

/** Guarda um par novo, jogando fora os mais velhos. */
export function pushPair(pairs: ClockPair[], pair: ClockPair): void {
  pairs.push(pair);
  if (pairs.length > MAX_PAIRS) pairs.splice(0, pairs.length - MAX_PAIRS);
}

/**
 * Converte um instante de `performance.now()` (ms) para o relógio do contexto (ms), pelo par mais
 * perto no tempo (os relógios andam juntos, mas não exatamente no mesmo passo). `null` sem par.
 */
export function toContextTime(p: number, pairs: readonly ClockPair[]): number | null {
  let best: ClockPair | null = null;
  for (const pair of pairs) {
    if (!best || Math.abs(pair.performance - p) < Math.abs(best.performance - p)) best = pair;
  }
  if (!best) return null;
  return best.context * 1000 + (p - best.performance);
}

/**
 * O atraso de saída que o contexto declara agora (ms, arredondado): o que a calibração guarda para
 * notar depois que o som trocou de saída (alto-falante ↔ Bluetooth). 0 antes de o som sair.
 */
export function outputDelayMs(ctx: AudioContext): number {
  const s = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return Number.isFinite(s) && s > 0 ? Math.round(s * 1000) : 0;
}

/** O atraso de saída que se aceita descontar (s): acima disto a leitura do navegador é ruim. */
export const MAX_OUTPUT_DELAY_S = 1;

/**
 * O instante do contexto (s) cujo som sai no alto-falante agora (`nowMs`, ms de
 * `performance.now()`): o mesmo relógio em que a porta MIDI põe as batidas. A tela que acende no
 * tempo usa este, e não `currentTime`, que é quando o som é entregue (no celular, 100 ms ou mais
 * antes de soar). Fica entre `currentTime − MAX_OUTPUT_DELAY_S` e `currentTime`.
 */
export function heardTime(ctx: AudioContext, nowMs: number): number {
  const now = ctx.currentTime;
  const ms = toContextTime(nowMs, [sampleClock(ctx, nowMs)]);
  const heard = ms === null ? now : ms / 1000;
  return Math.min(now, Math.max(now - MAX_OUTPUT_DELAY_S, heard));
}
