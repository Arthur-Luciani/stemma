/**
 * Detector de duplo toque/clique da barra de velocidade (#212), puro: dois toques próximos no
 * tempo **e** no espaço contam. Não usa o `dblclick` do navegador (ele não dispara no toque do
 * celular com `touch-action` e o `pointerdown` dos dois toques chega igual para mouse e dedo).
 */

export const DOUBLE_TAP_MS = 300;
/** Os dois toques têm que cair a até isto (px) um do outro: dois toques longe são dois ajustes. */
export const DOUBLE_TAP_PX = 24;

export interface Tap {
  /** `PointerEvent.timeStamp` (ms). */
  time: number;
  x: number;
  y: number;
}

export function isDoubleTap(
  previous: Tap | null,
  next: Tap,
  { ms = DOUBLE_TAP_MS, px = DOUBLE_TAP_PX }: { ms?: number; px?: number } = {},
): boolean {
  if (!previous) return false;
  const elapsed = next.time - previous.time;
  if (elapsed < 0 || elapsed > ms) return false;
  return Math.hypot(next.x - previous.x, next.y - previous.y) <= px;
}

/**
 * Guarda o último toque. Depois de um duplo, o terceiro toque começa de novo (não vira "duplo
 * de novo" com o segundo).
 */
export class DoubleTapDetector {
  private last: Tap | null = null;

  constructor(private readonly options: { ms?: number; px?: number } = {}) {}

  /** Registra um toque; `true` se ele fecha um duplo. */
  tap(tap: Tap): boolean {
    const double = isDoubleTap(this.last, tap, this.options);
    this.last = double ? null : tap;
    return double;
  }

  reset(): void {
    this.last = null;
  }
}
