import { useEffect, useRef } from 'react';

import type { Stem } from '../api/types';
import { cx } from './cx';
import {
  BRIGHTNESS_MS,
  cellColor,
  ledHeight,
  ledLayout,
  ledRect,
  litColumns,
  normalizeGains,
  readPalette,
  rgbString,
  sameGains,
  sameLit,
  stepGains,
  stepLit,
  waveColumns,
  windowPeaks,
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
  /**
   * O trecho que vai tocar (s): o loop, ou o começo do rascunho (ADR 0027). Só as colunas dele
   * ficam acesas; o resto apaga até o fantasma. Sem trecho, tudo aceso. Precisa de `duration`.
   */
  loop?: LedLoop | null;
  /**
   * Rascunho: o fim do trecho aceso segue esta posição (o cursor), lida fora do React a cada
   * quadro; o canvas só repinta quando a última coluna acesa muda.
   */
  litTo?: (() => number) | null;
  /** Desenha só este pedaço da música (s): a mini onda de cada trecho. Precisa de `duration`. */
  window?: LedLoop | null;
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
 * transição do brilho e do apagar fora do loop (~150 ms) é um `requestAnimationFrame` curto fora
 * do React, que para ao chegar (com menos movimento, a troca é direta, ADR 0024). A forma nunca depende do brilho. O
 * cursor não é daqui: quem usa o desenha por cima, como no `VisorWave` e nas faixas do PC.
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
  litTo = null,
  window: span = null,
  duration = 0,
  rows,
  cell = 6,
  label,
  className,
}: LedWaveProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<{ gains: Gains; lit: number[] } | null>(null);
  const reduced = useMediaQuery(REDUCED_MOTION_QUERY);
  // O objeto de brilho muda a cada render de quem usa; o que conta são os 4 números.
  const { vocals, drums, bass, other } = normalizeGains(brightness);
  const loopA = loop?.a;
  const loopB = loop?.b;
  const spanA = span?.a;
  const spanB = span?.b;
  // A função muda a cada render de quem usa; o que conta é ter ou não um rascunho.
  const follow = useRef(litTo);
  useEffect(() => {
    follow.current = litTo;
  }, [litTo]);
  const following = litTo !== null;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const to: Gains = { vocals, drums, bass, other };
    const palette = readPalette(getComputedStyle(el));
    const windowed =
      spanA === undefined || spanB === undefined
        ? peaks
        : windowPeaks(peaks, { a: spanA, b: spanB }, duration);
    const shape = { mode, peaks: windowed, energy, stem, only };
    const range = (): LedLoop | null => {
      if (loopA === undefined || loopB === undefined) return null;
      const end = following ? Math.max(loopA, follow.current?.() ?? loopA) : loopB;
      return { a: loopA, b: end };
    };

    let size = { width: 0, height: 0, dpr: 1 };
    const prepare = () => {
      const { width, height } = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      size = { width, height, dpr };
      el.width = Math.max(1, Math.round(width * dpr));
      el.height = Math.max(1, Math.round(height * dpr));
      const layout = ledLayout(width, height, { cell, rows });
      return { layout, columns: waveColumns(shape, layout.cols, layout.rows) };
    };
    let prepared = prepare();
    const litNow = () => litColumns(range(), duration, prepared.layout.cols);

    const paint = (gains: Gains, lit: number[]) => {
      shown.current = { gains, lit };
      const { layout, columns } = prepared;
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
          ctx.fillStyle = rgbString(cellColor(kind, lit[c] ?? 1, gains, palette));
          ctx.fillRect(x, y, px, px);
        }
      });
    };

    let frame = 0;
    const from = shown.current;
    const toLit = litNow();
    if (
      reduced ||
      from === null ||
      (sameGains(from.gains, to) && sameLit(from.lit, toLit)) ||
      from.lit.length !== toLit.length
    ) {
      paint(to, toLit);
    } else {
      paint(from.gains, from.lit);
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / BRIGHTNESS_MS);
        paint(stepGains(from.gains, to, t), stepLit(from.lit, toLit, t));
        frame = t < 1 ? requestAnimationFrame(step) : 0;
      };
      frame = requestAnimationFrame(step);
    }

    // O rascunho acende do começo até o cursor: um quadro por vez, só quando a coluna muda.
    let follower = 0;
    if (following) {
      const track = () => {
        const lit = litNow();
        const current = shown.current;
        if (frame === 0 && current && !sameLit(current.lit, lit)) paint(current.gains, lit);
        follower = requestAnimationFrame(track);
      };
      follower = requestAnimationFrame(track);
    }

    // Só redesenha se o tamanho (ou o DPR, no zoom) mudou: o primeiro aviso do observador é o de agora.
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        const rect = el.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        if (rect.width === size.width && rect.height === size.height && dpr === size.dpr) return;
        prepared = prepare();
        paint(shown.current?.gains ?? to, litNow());
      });
      observer.observe(el);
    }
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(follower);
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
    following,
    spanA,
    spanB,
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
