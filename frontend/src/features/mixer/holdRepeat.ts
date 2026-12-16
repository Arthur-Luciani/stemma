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

/** Como um botão repete ao segurar: o 1º passo, o tamanho dos seguintes e o ritmo. */
export interface HoldOptions {
  /** O passo do toque (e do acionamento pelo teclado). */
  first: number;
  /** O passo de cada repetição, pelo tempo segurado (ms). */
  step: (heldMs: number) => number;
  /** Espera antes da 1ª repetição (ms). */
  delayMs: number;
  /** Intervalo entre as repetições, pelo tempo segurado (ms). */
  tickMs: (heldMs: number) => number;
}

/** O −0,1/+0,1 dos Trechos (ADR 0027): 0,1 s, e mais depois de segurar. */
export const NUDGE_HOLD: HoldOptions = {
  first: NUDGE_S,
  step: holdStep,
  delayMs: HOLD_DELAY_MS,
  tickMs: () => HOLD_TICK_MS,
};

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
 * Botões −/+ que aceleram ao segurar. `onStep(delta, held)` aplica o passo e diz se ainda dá para
 * andar (no começo ou no fim da música, ou no original da velocidade, a repetição para); `held` é
 * `false` no toque (e no acionamento do teclado) e `true` nas repetições. Pelo teclado (Enter,
 * Espaço), cada toque é um passo: o `click` que vem depois de um toque de ponteiro não conta de
 * novo. `holding` é a direção segurada agora (para o botão mostrar « ou »). Por padrão é o −0,1/+0,1
 * dos Trechos; a velocidade do Treino (#249) passa as próprias `options`.
 */
export function useHoldRepeat(
  onStep: (delta: number, held: boolean) => boolean,
  options: HoldOptions = NUDGE_HOLD,
): {
  holding: -1 | 1 | null;
  handlers: (dir: -1 | 1) => HoldHandlers;
} {
  const step = useRef(onStep);
  const timing = useRef(options);
  useEffect(() => {
    step.current = onStep;
    timing.current = options;
  }, [onStep, options]);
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
    if (!step.current(dir * timing.current.first, false)) return;
    const tick = () => {
      const held = performance.now() - t0;
      if (!step.current(dir * timing.current.step(held), true)) {
        timer.current = null;
        setHolding(null);
        return;
      }
      timer.current = setTimeout(tick, timing.current.tickMs(held));
    };
    timer.current = setTimeout(tick, timing.current.delayMs);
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
        step.current(dir * timing.current.first, false);
      },
    }),
    [start, stop],
  );

  return { holding, handlers };
}
