import { useEffect, useMemo, useRef, type AnimationEventHandler, type CSSProperties } from 'react';

import { cx } from './cx';
import { decodeCover, decodePanel, LED_GRID, panelColors, type LedGrid } from './ledCover';
import styles from './LedPanel.module.css';

/** Cada LED vira um quadrado de 7px com 1px de folga no canvas (ampliado sem suavizar). */
const CELL = 8;

interface LedPanelProps {
  /** Painel do servidor (`cover.json`); sem ele, o ícone 16×16 ampliado. */
  panel?: { cols: number; rows: number; rgb: string } | null;
  /** Ícone 16×16 (`session.cover`), enquanto o painel não chega. */
  cover: string | null;
  className?: string;
  style?: CSSProperties;
  onAnimationEnd?: AnimationEventHandler<HTMLSpanElement>;
}

/**
 * Painel grande da capa em LED (#68, porta): 48×48 (ou 60×34 se a capa for larga), LEDs
 * quadrados com 1px entre eles, cor reforçada em 7 níveis e o quase preto apagado. Desenha
 * uma vez por grade num canvas; quem mexe (crescer, encolher) é o CSS de quem usa.
 */
export function LedPanel({ panel, cover, className, style, onAnimationEnd }: LedPanelProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const grid = useMemo<LedGrid | null>(() => {
    const big = decodePanel(panel);
    if (big) return big;
    const icon = decodeCover(cover);
    return icon ? { cols: LED_GRID, rows: LED_GRID, pixels: icon } : null;
  }, [panel, cover]);

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context || !grid) return;
    context.clearRect(0, 0, grid.cols * CELL, grid.rows * CELL);
    panelColors(grid).forEach((color, cell) => {
      context.fillStyle = color;
      const x = (cell % grid.cols) * CELL;
      const y = Math.floor(cell / grid.cols) * CELL;
      context.fillRect(x, y, CELL - 1, CELL - 1);
    });
  }, [grid]);

  const cols = grid?.cols ?? LED_GRID;
  const rows = grid?.rows ?? LED_GRID;
  return (
    <span
      className={cx(styles.panel, className)}
      style={{ aspectRatio: `${String(cols)} / ${String(rows)}`, ...style }}
      aria-hidden="true"
      data-cols={cols}
      data-rows={rows}
      onAnimationEnd={onAnimationEnd}
    >
      <canvas ref={canvas} width={cols * CELL} height={rows * CELL} className={styles.canvas} />
    </span>
  );
}
