/**
 * Conversão do relógio das batidas para o do áudio (#294). O MIDI carimba cada nota no relógio de
 * `performance.now()` (ms); o clique é agendado no relógio do `AudioContext` (s). O par de
 * `getOutputTimestamp()` diz que o som do instante `contexto` sai no alto-falante no instante
 * `performance`: com ele, uma batida vira o instante do som que se ouvia quando ela chegou, o
 * mesmo relógio da agenda. O que sobra (Bluetooth, módulo) é a latência que a calibração mede.
 */
export interface ParDeRelogio {
  /** s, no relógio do `AudioContext`. */
  contexto: number;
  /** ms, no relógio de `performance.now()`. */
  performance: number;
}

/** Quantos pares guardar: com uma amostra a cada 200 ms, os últimos 10 s. */
export const PARES_MAX = 50;

/**
 * Um par do relógio agora. Sem `getOutputTimestamp` (ou antes de o áudio começar a sair), estima
 * pelo atraso de saída que o contexto declara.
 */
export function amostrarRelogio(ctx: AudioContext, agora: number): ParDeRelogio {
  const out = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (out?.contextTime && out.performanceTime && out.contextTime > 0 && out.performanceTime > 0) {
    return { contexto: out.contextTime, performance: out.performanceTime };
  }
  const saida = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return { contexto: ctx.currentTime, performance: agora + saida * 1000 };
}

/** Guarda um par novo, jogando fora os mais velhos. */
export function guardarPar(pares: ParDeRelogio[], par: ParDeRelogio): void {
  pares.push(par);
  if (pares.length > PARES_MAX) pares.splice(0, pares.length - PARES_MAX);
}

/**
 * Converte um instante de `performance.now()` (ms) para o relógio do contexto (ms), pelo par mais
 * perto no tempo (os relógios andam juntos, mas não exatamente no mesmo passo). `null` sem par.
 */
export function paraContexto(p: number, pares: readonly ParDeRelogio[]): number | null {
  let melhor: ParDeRelogio | null = null;
  for (const par of pares) {
    if (!melhor || Math.abs(par.performance - p) < Math.abs(melhor.performance - p)) melhor = par;
  }
  if (!melhor) return null;
  return melhor.contexto * 1000 + (p - melhor.performance);
}

/**
 * O atraso de saída que o contexto declara agora (ms, arredondado): o que a calibração guarda para
 * notar depois que o som trocou de saída (alto-falante ↔ Bluetooth). 0 antes de o som sair.
 */
export function atrasoDeSaidaMs(ctx: AudioContext): number {
  const s = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return Number.isFinite(s) && s > 0 ? Math.round(s * 1000) : 0;
}

/** O atraso de saída que se aceita descontar (s): acima disto a leitura do navegador é ruim. */
export const ATRASO_SAIDA_MAX_S = 1;

/**
 * O instante do contexto (s) cujo som sai no alto-falante agora (`agora`, ms de
 * `performance.now()`): o mesmo relógio em que a porta MIDI põe as batidas. A tela que acende no
 * tempo usa este, e não `currentTime`, que é quando o som é entregue (no celular, 100 ms ou mais
 * antes de soar). Fica entre `currentTime − ATRASO_SAIDA_MAX_S` e `currentTime`.
 */
export function instanteOuvido(ctx: AudioContext, agora: number): number {
  const now = ctx.currentTime;
  const ms = paraContexto(agora, [amostrarRelogio(ctx, agora)]);
  const ouvido = ms === null ? now : ms / 1000;
  return Math.min(now, Math.max(now - ATRASO_SAIDA_MAX_S, ouvido));
}
