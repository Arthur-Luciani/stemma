import { useRef, type PointerEvent } from 'react';

const RULER_STEPS = [5, 10, 15, 30, 60, 120, 300];

/** Marcas da régua (s): o menor passo que dá no máximo `maxTicks` marcas. */
export function rulerTicks(duration: number, maxTicks = 8): number[] {
  if (!(duration > 0)) return [];
  const step =
    RULER_STEPS.find((s) => Math.floor(duration / s) + 1 <= maxTicks) ??
    RULER_STEPS[RULER_STEPS.length - 1] ??
    60;
  const ticks: number[] = [];
  for (let t = 0; t < duration; t += step) ticks.push(t);
  return ticks;
}

interface TimelineGestureOptions {
  duration: number;
  onSeek: (seconds: number) => void;
  /** Posição (s) sob o dedo enquanto arrasta; `null` ao soltar ou cancelar. */
  onScrub?: (seconds: number | null) => void;
  /**
   * Margem (px) em cada lado que não é linha do tempo: na onda em LED, o tempo vai da borda do
   * primeiro LED à do último, como o cursor desenhado (`calc(inset + progress × (100% − 2 inset))`).
   */
  inset?: number;
}

/**
 * Toque/clique na linha do tempo faz seek; arrastar move só o cursor (`onScrub`) e faz seek ao
 * soltar. Não marca loop: o loop é o trecho ativo (ADR 0022). Os handlers vão no elemento que
 * cobre a linha do tempo.
 */
export function useTimelineGesture({
  duration,
  onSeek,
  onScrub,
  inset = 0,
}: TimelineGestureOptions) {
  const active = useRef(false);

  const secondsAt = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = rect.width - 2 * inset;
    if (width <= 0) return 0;
    return Math.min(Math.max((event.clientX - rect.left - inset) / width, 0), 1) * duration;
  };

  const end = () => {
    if (active.current) onScrub?.(null);
    active.current = false;
  };

  const handlers = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !(duration > 0)) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      active.current = true;
      onScrub?.(secondsAt(event));
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (active.current) onScrub?.(secondsAt(event));
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      if (!active.current) return;
      end();
      onSeek(secondsAt(event));
    },
    onPointerCancel: end,
    // Perder a captura sem up/cancel (re-render, janela sem foco) também encerra o gesto.
    onLostPointerCapture: end,
  };

  return { handlers };
}
