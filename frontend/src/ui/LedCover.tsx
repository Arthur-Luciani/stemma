import { useEffect, useMemo, useRef, type CSSProperties } from 'react';

import { cx } from './cx';
import {
  LED_GRID,
  coverSeed,
  decodeCover,
  ledColors,
  litCount,
  litRanks,
  type LedMode,
} from './ledCover';
import styles from './LedCover.module.css';
import { REDUCED_MOTION_QUERY, useMediaQuery } from './useMediaQuery';

/** Duração do acender entre dois avisos de progresso (chegam a cada ~0,5 s). */
export const LIGHT_UP_MS = 400;

interface LedCoverProps {
  /** Ícone do servidor (16×16 RGB em base64); sem ele, o ícone do app. */
  cover: string | null;
  /** Lado em px; sem ele, o `--led-size` vem do CSS de quem usa (ex.: muda por media query). */
  size?: number;
  mode: LedMode;
  /** No cinza: fração (0–1) dos LEDs que já acenderam; `null` = nenhum. */
  lit?: number | null;
  className?: string;
}

/**
 * Capa em painel de LED (ADR 0021). Desenha num canvas de 16×16 ampliado sem suavizar, e só
 * quando as props mudam: o acender é um `requestAnimationFrame` curto, fora do React, até
 * chegar no progresso novo (com menos movimento, troca direta). Decorativa: o título ao lado
 * já diz qual é a música.
 */
export function LedCover({ cover, size, mode, lit = null, className }: LedCoverProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<{ cover: string; count: number | null } | null>(null);
  const reduced = useMediaQuery(REDUCED_MOTION_QUERY);
  const pixels = useMemo(() => decodeCover(cover), [cover]);
  const ranks = useMemo(
    () => (cover && pixels ? litRanks(coverSeed(cover)) : null),
    [cover, pixels],
  );
  const target = mode === 'gray' && lit !== null ? litCount(lit) : null;

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context || !pixels || !cover) return;
    const draw = (count: number | null) => {
      shown.current = { cover, count };
      const colors = ledColors({ pixels, mode, lit: count, ranks, glow: !reduced });
      colors.forEach((color, cell) => {
        context.fillStyle = color;
        context.fillRect(cell % LED_GRID, Math.floor(cell / LED_GRID), 1, 1);
      });
    };
    const from = shown.current?.cover === cover ? shown.current.count : null;
    // Só anima subindo, a partir do que já está na tela; o resto troca direto.
    if (reduced || target === null || from === null || target <= from) {
      draw(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / LIGHT_UP_MS);
      draw(Math.round(from + (target - from) * t));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [cover, pixels, ranks, mode, target, reduced]);

  const style =
    size === undefined ? undefined : ({ '--led-size': `${String(size)}px` } as CSSProperties);
  if (!pixels) {
    return (
      <span
        className={cx(styles.led, styles.logo, className)}
        style={style}
        aria-hidden="true"
        data-led
      >
        <svg viewBox="0 0 100 100" className={styles.bars}>
          <rect x="15" y="42" width="15" height="46" className={styles.vocals} />
          <rect x="34" y="14" width="15" height="74" className={styles.drums} />
          <rect x="53" y="30" width="15" height="58" className={styles.bass} />
          <rect x="72" y="58" width="15" height="30" className={styles.other} />
        </svg>
      </span>
    );
  }
  return (
    <span
      className={cx(styles.led, className)}
      style={style}
      aria-hidden="true"
      data-led
      data-mode={mode}
      data-lit={target ?? undefined}
    >
      <canvas ref={canvas} width={LED_GRID} height={LED_GRID} className={styles.canvas} />
    </span>
  );
}
