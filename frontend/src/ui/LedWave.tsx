import { useEffect, useRef } from 'react';

import type { Stem } from '../api/types';
import { cx } from './cx';
import {
  BRIGHTNESS_MS,
  cellColor,
  ledHeight,
  ledLayout,
  ledRect,
  loopColumns,
  normalizeGains,
  readPalette,
  rgbString,
  sameGains,
  stepGains,
  waveColumns,
  type Gains,
  type LedLoop,
  type StemPeaksMap,
} from './waveGrid';
import styles from './LedWave.module.css';
import { REDUCED_MOTION_QUERY, useMediaQuery } from './useMediaQuery';

interface LedWaveProps {
  /** `stack`: a mistura, com os stems empilhados; `lane`: um stem só (faixas do PC). */
  mode: 'stack' | 'lane';
  /** Peaks por stem (0–1). Sem eles, a fita fica "sem forma": só os LEDs apagados. */
  peaks?: StemPeaksMap | null;
  /**
   * Energia da mistura (os peaks do áudio baixado): dá a forma antes de os stems existirem.
   * Com ela e só parte dos stems, o que falta fica no neutro (a forma não muda quando chegam).
   */
  energy?: readonly number[] | null;
  /** Modo faixa: o stem desenhado. */
  stem?: Stem;
  /** Modo pilha: só a camada deste stem (a forma continua a da pilha inteira). */
  only?: Stem;
  /** Sem fundo nem LEDs apagados: só os acesos, para uma camada passar por cima de outra coisa. */
  transparent?: boolean;
  /** Brilho de cada stem: 0 fantasma, 1 normal, > 1 clareia. O que falta fica em 1. */
  brightness?: Partial<Record<Stem, number>>;
  /** Trecho do loop (s): o fundo das colunas dele é clareado. Precisa de `duration`. */
  loop?: LedLoop | null;
  duration?: number;
  /** Linhas de LED; sem elas, a onda preenche a altura do pai, que precisa ter altura definida. */
  rows?: number;
  /** Lado do LED em px (quadrado, com 1 px de vão). */
  cell?: number;
  /** Texto para leitor de tela; sem ele, a onda é decorativa. */
  label?: string;
  className?: string;
}

/**
 * Fita e ondas em LED (ADR 0026), num `<canvas>` que desenha em px de dispositivo. O React só
 * passa props: o canvas redesenha quando mudam o tamanho, os peaks, o loop ou o brilho; a
 * transição do brilho (~150 ms) é um `requestAnimationFrame` curto fora do React, que para ao
 * chegar (com menos movimento, a troca é direta, ADR 0024). A forma nunca depende do brilho. O
 * cursor não é daqui: quem usa o desenha por cima, como no `MixWaveform`.
 *
 * O canvas fica fora do fluxo (absoluto dentro do `<span>`): o tamanho vem do CSS, nunca do
 * buffer do canvas, então desenhar não muda a medida. `peaks` e `energy` são comparados por
 * identidade: quem usa deve passar a mesma referência entre renders (dados do TanStack Query ou
 * `useMemo`), senão o canvas refaz a forma a cada render.
 */
export function LedWave({
  mode,
  peaks = null,
  energy = null,
  stem,
  only,
  transparent = false,
  brightness,
  loop = null,
  duration = 0,
  rows,
  cell = 6,
  label,
  className,
}: LedWaveProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<Gains | null>(null);
  const reduced = useMediaQuery(REDUCED_MOTION_QUERY);
  // O objeto de brilho muda a cada render de quem usa; o que conta são os 4 números.
  const { vocals, drums, bass, other } = normalizeGains(brightness);
  const loopA = loop?.a;
  const loopB = loop?.b;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const to: Gains = { vocals, drums, bass, other };
    const palette = readPalette(getComputedStyle(el));
    const shape = { mode, peaks, energy, stem, only };
    const trecho = loopA === undefined || loopB === undefined ? null : { a: loopA, b: loopB };

    let size = { width: 0, height: 0, dpr: 1 };
    const prepare = () => {
      const { width, height } = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      size = { width, height, dpr };
      el.width = Math.max(1, Math.round(width * dpr));
      el.height = Math.max(1, Math.round(height * dpr));
      const layout = ledLayout(width, height, { cell, rows });
      return {
        layout,
        columns: waveColumns(shape, layout.cols, layout.rows),
        inLoop: loopColumns(trecho, duration, layout.cols),
      };
    };
    let prepared = prepare();

    const paint = (gains: Gains) => {
      shown.current = gains;
      const { layout, columns, inLoop } = prepared;
      if (transparent) {
        ctx.clearRect(0, 0, el.width, el.height);
      } else {
        ctx.fillStyle = rgbString(palette.back);
        ctx.fillRect(0, 0, el.width, el.height);
      }
      columns.forEach((column, c) => {
        for (let row = 0; row < layout.rows; row++) {
          const kind = column[layout.rows - 1 - row] ?? null;
          if (transparent && kind === null) continue;
          const { x, y, size: px } = ledRect(layout, c, row, size.dpr);
          ctx.fillStyle = rgbString(cellColor(kind, inLoop[c] ?? false, gains, palette));
          ctx.fillRect(x, y, px, px);
        }
      });
    };

    let frame = 0;
    const from = shown.current;
    if (reduced || from === null || sameGains(from, to)) {
      paint(to);
    } else {
      paint(from);
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / BRIGHTNESS_MS);
        paint(stepGains(from, to, t));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }

    // Só redesenha se o tamanho (ou o DPR, no zoom) mudou: o primeiro aviso do observador é o de agora.
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        const rect = el.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        if (rect.width === size.width && rect.height === size.height && dpr === size.dpr) return;
        prepared = prepare();
        paint(shown.current ?? to);
      });
      observer.observe(el);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [
    mode,
    peaks,
    energy,
    stem,
    only,
    transparent,
    vocals,
    drums,
    bass,
    other,
    loopA,
    loopB,
    duration,
    rows,
    cell,
    reduced,
  ]);

  return (
    <span
      className={cx(styles.wave, className)}
      style={rows === undefined ? undefined : { height: `${String(ledHeight(rows, cell))}px` }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-led-wave={mode}
      data-transparent={transparent || undefined}
    >
      <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />
    </span>
  );
}
