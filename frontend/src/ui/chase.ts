/**
 * "Nada pula" (ADR 0026, #129): o valor mostrado persegue o real a no máximo uma linha do painel
 * (1/16) a cada 75 ms. Um salto de 0 para 100% do yt-dlp vira ~1,2 s de preenchimento; a
 * separação e a contagem da cancelada (que desce até 0) usam a mesma regra.
 */
export const CHASE_STEP = 1 / 16;
export const CHASE_MS = 75;

/** O próximo valor mostrado (0–1) depois de `dtMs`, em direção a `target`. */
export function chase(shown: number, target: number, dtMs: number): number {
  const max = (CHASE_STEP * Math.max(0, dtMs)) / CHASE_MS;
  const diff = target - shown;
  if (Math.abs(diff) <= max) return target;
  return shown + Math.sign(diff) * max;
}
