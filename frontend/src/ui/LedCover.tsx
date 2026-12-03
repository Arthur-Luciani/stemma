import { useEffect, useMemo, useRef, type CSSProperties, type Ref } from 'react';

import { cx } from './cx';
import {
  LED_COUNT,
  LED_GRID,
  coverSeed,
  decodeCover,
  defectCell,
  ledColors,
  litCount,
  litRanks,
  type LedMode,
} from './ledGrid';
import styles from './LedCover.module.css';
import { parseColor } from './waveGrid';
import { REDUCED_MOTION_QUERY, useMediaQuery } from './useMediaQuery';

/** Duração do acender entre dois avisos de progresso (chegam a cada ~0,5 s). */
export const LIGHT_UP_MS = 400;

/** Ícone sem capa, mas com sinal ou defeito: tudo apagado (cinza baixo) por baixo. */
const NO_PIXELS = new Uint8Array(LED_COUNT * 3);

/**
 * A moldura do painel de LED (ADR 0021): contorno de tinta, fundo do "hardware", canvas ampliado
 * sem suavizar e a trama por cima. O `LedCover` (16×16) e a capa grande do acompanhamento (ADR
 * 0026, desenhada pela cena da tela, em 48×48 desde a #146) usam a mesma. `large`: o contorno e a
 * trama da capa de 272/480 px. `grid`: LEDs por lado (16 no ícone, 48 na capa grande).
 */
export function LedFrame({
  size,
  large = false,
  grid = LED_GRID,
  className,
  canvasRef,
  data,
}: {
  size?: number;
  large?: boolean;
  grid?: number;
  className?: string;
  canvasRef: Ref<HTMLCanvasElement>;
  data?: Record<`data-${string}`, string | number | undefined>;
}) {
  const style = {
    ...(size === undefined ? {} : { '--led-size': `${String(size)}px` }),
    ...(grid === LED_GRID ? {} : { '--led-cells': grid }),
  } as CSSProperties;
  return (
    <span
      className={cx(
        styles.led,
        large && styles.large,
        grid !== LED_GRID && styles.dense,
        className,
      )}
      style={style}
      aria-hidden="true"
      data-led
      {...data}
    >
      <canvas ref={canvasRef} width={grid} height={grid} className={styles.canvas} />
    </span>
  );
}

interface LedCoverProps {
  /** Ícone do servidor (16×16 RGB em base64); sem ele, o ícone do app. */
  cover: string | null;
  /** Lado em px; sem ele, o `--led-size` vem do CSS de quem usa (ex.: muda por media query). */
  size?: number;
  mode: LedMode;
  /** No cinza: fração (0–1) dos LEDs que já acenderam; `null` = nenhum. */
  lit?: number | null;
  /** Baixando (ADR 0026): fração (0–1) das linhas com o sinal, subindo; `null` = fora do download. */
  signal?: number | null;
  /** Falha (ADR 0026): cinza, com um LED preso em vermelho. */
  defect?: boolean;
  className?: string;
}

/**
 * Capa em painel de LED (ADR 0021). Desenha num canvas de 16×16 ampliado sem suavizar, e só
 * quando as props mudam: o acender (e o sinal do download subindo) é um `requestAnimationFrame`
 * curto, fora do React, até chegar no progresso novo (com menos movimento, troca direta).
 * Decorativa: o título ao lado já diz qual é a música.
 *
 * O ícone pequeno (pílula, fila do PC, Biblioteca) segue a ADR 0026: separando acende, baixando
 * mostra o sinal subindo, na fila fica parado e na falha fica cinza com o LED vermelho. Nada roda
 * sem o progresso mudar.
 */
export function LedCover({
  cover,
  size,
  mode,
  lit = null,
  signal = null,
  defect = false,
  className,
}: LedCoverProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<{ key: string; count: number | null } | null>(null);
  const reduced = useMediaQuery(REDUCED_MOTION_QUERY);
  const decoded = useMemo(() => decodeCover(cover), [cover]);
  const drawn = decoded !== null || signal !== null || defect;
  const pixels = decoded ?? (drawn ? NO_PIXELS : null);
  const ranks = useMemo(
    () => (cover && decoded ? litRanks(coverSeed(cover)) : null),
    [cover, decoded],
  );
  // O que sobe animado: os LEDs acesos (separando) ou as linhas do sinal (baixando).
  const rows = signal === null ? null : Math.ceil(Math.min(1, Math.max(0, signal)) * LED_GRID);
  const target = rows ?? (mode === 'gray' && lit !== null ? litCount(lit) : null);
  const key = `${cover ?? ''}:${rows === null ? 'lit' : 'signal'}`;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context || !pixels) return;
    const red = parseColor(getComputedStyle(element).getPropertyValue('--led-red')) ?? undefined;
    const draw = (count: number | null) => {
      shown.current = { key, count };
      const colors = ledColors({
        pixels,
        mode,
        lit: rows === null ? count : null,
        ranks,
        glow: !reduced,
        signal: rows === null ? null : (count ?? 0),
        defect: defect ? defectCell(ranks) : null,
        red,
      });
      colors.forEach((color, cell) => {
        context.fillStyle = color;
        context.fillRect(cell % LED_GRID, Math.floor(cell / LED_GRID), 1, 1);
      });
    };
    const from = shown.current?.key === key ? shown.current.count : null;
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
  }, [key, pixels, ranks, mode, target, rows, defect, reduced]);

  if (!pixels) {
    const style =
      size === undefined ? undefined : ({ '--led-size': `${String(size)}px` } as CSSProperties);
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
    <LedFrame
      size={size}
      className={className}
      canvasRef={canvas}
      data={{
        'data-mode': mode,
        'data-lit': rows === null ? (target ?? undefined) : undefined,
        'data-signal': rows ?? undefined,
        'data-defect': defect ? 'true' : undefined,
      }}
    />
  );
}
