import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';

import { NUDGE_S } from './sections';

/** Segurar o −0,1/+0,1: o 1º passo sai no toque; a repetição começa depois disso. */
export const HOLD_DELAY_MS = 400;
/** Intervalo entre os passos repetidos. */
export const HOLD_TICK_MS = 90;

/**
 * Tamanho do passo pelo tempo segurado (ADR 0027): 0,1 s; 0,5 s depois de 1,3 s; 1 s depois de
 * 2,6 s; 2 s depois de 4 s.
 */
export function holdStep(heldMs: number): number {
  if (heldMs > 4000) return 2;
  if (heldMs > 2600) return 1;
  if (heldMs > 1300) return 0.5;
  return NUDGE_S;
}

/** Os handlers de um botão −0,1 (`-1`) ou +0,1 (`1`). */
export interface HoldHandlers {
  onPointerDown: (event: PointerEvent) => void;
  onPointerUp: () => void;
  onPointerLeave: () => void;
  onPointerCancel: () => void;
  onContextMenu: (event: { preventDefault: () => void }) => void;
  onClick: () => void;
}

/**
 * −0,1/+0,1 que aceleram ao segurar. `onStep(delta)` move o cursor e diz se ainda dá para andar
 * (no começo ou no fim da música, a repetição para). Pelo teclado (Enter, Espaço), cada toque é
 * um passo: o `click` que vem depois de um toque de ponteiro não conta de novo. `holding` é a
 * direção segurada agora (para o botão mostrar « ou »).
 */
export function useHoldRepeat(onStep: (delta: number) => boolean): {
  holding: -1 | 1 | null;
  handlers: (dir: -1 | 1) => HoldHandlers;
} {
  const step = useRef(onStep);
  useEffect(() => {
    step.current = onStep;
  }, [onStep]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const byPointer = useRef(false);
  const [holding, setHolding] = useState<-1 | 1 | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    // O click que vem logo depois do toque não é um passo a mais; o do teclado (sem toque) é.
    if (pointerTimer.current !== null) clearTimeout(pointerTimer.current);
    pointerTimer.current = setTimeout(() => {
      byPointer.current = false;
    }, HOLD_DELAY_MS);
    setHolding(null);
  }, []);

  const start = useCallback((dir: -1 | 1) => {
    if (timer.current !== null) clearTimeout(timer.current);
    byPointer.current = true;
    const t0 = performance.now();
    setHolding(dir);
    if (!step.current(dir * NUDGE_S)) return;
    const tick = () => {
      if (!step.current(dir * holdStep(performance.now() - t0))) {
        timer.current = null;
        setHolding(null);
        return;
      }
      timer.current = setTimeout(tick, HOLD_TICK_MS);
    };
    timer.current = setTimeout(tick, HOLD_DELAY_MS);
  }, []);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      if (pointerTimer.current !== null) clearTimeout(pointerTimer.current);
    },
    [],
  );

  const handlers = useCallback(
    (dir: -1 | 1): HoldHandlers => ({
      onPointerDown: (event) => {
        // Só o botão principal (ou o toque): o direito abre o menu, que já é cancelado.
        if (event.button !== 0) return;
        start(dir);
      },
      onPointerUp: stop,
      onPointerLeave: stop,
      onPointerCancel: stop,
      onContextMenu: (event) => {
        event.preventDefault();
      },
      onClick: () => {
        if (byPointer.current) {
          byPointer.current = false;
          return;
        }
        step.current(dir * NUDGE_S);
      },
    }),
    [start, stop],
  );

  return { holding, handlers };
}
