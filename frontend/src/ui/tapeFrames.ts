/**
 * A fita da espera (ADR 0026, PR 3 da #129): a linha do tempo da música em LED durante a fila, o
 * download e a separação. Funções puras: de um instante para a cor de cada LED (linha a linha, de
 * cima para baixo); quem desenha é a cena da tela. Fórmulas do componente `R17-Fita` do painel
 * Impresso. A **forma** é a do `LedWave` (`waveColumns` do `waveGrid`, modo pilha com a energia
 * dos peaks de origem e os stems já gravados): a fita e a onda do mixer são o mesmo desenho.
 * - fila: apagada; conectando: só o primeiro LED piscando;
 * - chegando: as colunas chegam com alturas de ruído (ainda sem a forma da música);
 * - passagem: cada coluna troca o ruído pela altura real, espalhada, com um brilho curto;
 * - separando: as colunas já separadas acendem e a cabeça brilha com a energia; os stems gravados
 *   pintam a parte deles;
 * - falha: o LED vermelho no ponto em que parou; cancelada: drena até o começo e se apaga.
 */
import type { Stem } from '../api/types';
import type { Rgb } from './ledGrid';
import { mix, type Frame, type TrackPalette } from './panelFrames';
import type { WaveCell } from './waveGrid';

export type TapeStage = 'queued' | 'download' | 'separation' | 'ready';

/** Tiques da cancelada: drena (~0,8 s) e depois se apaga (~0,8 s). */
export const DRAIN_TICKS = 8;
export const TAPE_OFF_TICKS = 16;

export interface TapeInput {
  cols: number;
  rows: number;
  /** A forma (`waveColumns`), `cells[0]` embaixo; `null` ou vazia = sem forma (ruído). */
  shape: readonly (readonly WaveCell[])[] | null;
  stage: TapeStage;
  /** No download: conectando (só o primeiro LED), chegando ou procurando a capa. */
  moment?: 'connecting' | 'arriving' | 'cover';
  /** Fração baixada (0–1, já suavizada). */
  down: number;
  /** Fração da música já separada (0–1, já suavizada). */
  sep: number;
  /** Passagem baixando → separando (0–1); 1 = a forma real em todas as colunas. */
  resolve: number;
  tick: number;
  /** Energia (0–1) do trecho que está sendo separado: o brilho da cabeça. */
  amp: number;
  /** Tiques desde a falha (o LED vermelho no ponto em que parou). */
  failed?: number | null;
  /** Tiques desde o cancelamento (drena e apaga). */
  cancelled?: number | null;
  still?: boolean;
  palette: TrackPalette;
  stems: Record<Stem, Rgb>;
}

/** Ruído da fita (0–1), fixo por índice. */
export function tapeNoise(i: number): number {
  const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
  return x - Math.floor(x);
}

/** Altura (em LEDs) de uma coluna ainda sem forma. */
export function noiseHeight(c: number, rows: number): number {
  return Math.max(1, Math.round((0.25 + 0.6 * tapeNoise(c * 7 + 3)) * rows));
}

/** A ordem espalhada da passagem por coluna (Park–Miller, semente fixa, como no painel). */
export function columnOrder(cols: number): number[] {
  let seed = 91;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const order = Array.from({ length: cols }, (_, i) => i);
  for (let i = cols - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j] ?? 0, order[i] ?? 0];
  }
  const ranks = new Array<number>(cols);
  order.forEach((col, k) => {
    ranks[col] = k;
  });
  return ranks;
}

/** Quantas colunas cabem numa fração (0–1). */
export const columnsOf = (fraction: number, cols: number) =>
  Math.round(Math.min(1, Math.max(0, fraction)) * cols);

const hasForm = (shape: TapeInput['shape']) =>
  !!shape && shape.some((column) => column.some((cell) => cell !== null));

export function tapeFrame(input: TapeInput): Frame {
  const { cols, rows, palette, tick } = input;
  const { off, lit, dim, white } = palette;
  const out: Frame = Array.from({ length: cols * rows }, () => off);
  const set = (c: number, k: number, color: Rgb) => {
    out[(rows - 1 - k) * cols + c] = color;
  };
  if (cols <= 0 || rows <= 0 || input.stage === 'queued') return out;

  const cancelled = input.cancelled ?? null;
  const failed = cancelled === null ? (input.failed ?? null) : null;
  const drain = (count: number) =>
    cancelled === null
      ? count
      : Math.max(0, Math.round(count * (1 - Math.min(1, cancelled / DRAIN_TICKS))));
  const fadeOut =
    cancelled === null
      ? 0
      : Math.min(1, Math.max(0, (cancelled - DRAIN_TICKS) / (TAPE_OFF_TICKS - DRAIN_TICKS)));
  const finish = (color: Rgb) => (fadeOut > 0 ? mix(color, off, fadeOut) : color);
  const noiseColor = (c: number, k: number) => mix(dim, lit, 0.35 * tapeNoise(c * 31 + k));

  if (input.stage === 'download') {
    if (input.moment === 'connecting' && failed === null && cancelled === null) {
      if (input.still || tick % 10 < 5) set(0, 0, lit);
      return out;
    }
    const downCols = columnsOf(input.down, cols);
    const shown = drain(downCols);
    for (let c = 0; c < shown; c++) {
      const head =
        failed === null && cancelled === null && input.moment !== 'cover' && c >= downCols - 2;
      for (let k = 0; k < noiseHeight(c, rows); k++) {
        let color = noiseColor(c, k);
        if (head) color = mix(color, white, c === downCols - 1 ? 0.8 : 0.4);
        if (failed !== null && c === downCols - 1) color = failColor(failed, k, palette);
        set(c, k, finish(color));
      }
    }
    return out;
  }

  // Separação e pronta: a forma da música (ou o ruído, sem os peaks).
  const form = hasForm(input.shape);
  const order = columnOrder(cols);
  const resolved = columnsOf(input.resolve, cols);
  const sepCols = input.stage === 'ready' ? cols : columnsOf(input.sep, cols);
  const doneCols = drain(sepCols);
  for (let c = 0; c < cols; c++) {
    const flipAt = order[c] ?? 0;
    if (flipAt >= resolved) {
      for (let k = 0; k < noiseHeight(c, rows); k++) set(c, k, finish(noiseColor(c, k)));
      continue;
    }
    const flash =
      resolved < cols && resolved - flipAt < 6 ? 0.6 * (1 - (resolved - flipAt) / 6) : 0;
    const done = c < doneCols;
    const head =
      input.stage === 'separation' &&
      failed === null &&
      cancelled === null &&
      sepCols < cols &&
      c === sepCols;
    const column = form ? (input.shape?.[c] ?? []) : null;
    const height = column ? column.length : noiseHeight(c, rows);
    for (let k = 0; k < height; k++) {
      const cell = column ? (column[k] ?? null) : 'lit';
      if (cell === null) continue;
      let color: Rgb = !done ? dim : cell === 'lit' ? lit : input.stems[cell];
      if (head) color = mix(lit, white, 0.3 + 0.7 * input.amp);
      if (cancelled !== null && cancelled < DRAIN_TICKS && c === doneCols)
        color = mix(color, white, 0.6);
      if (failed !== null && c === sepCols - 1) color = failColor(failed, k, palette);
      if (flash) color = mix(color, white, flash);
      set(c, k, finish(color));
    }
  }
  return out;
}

/** O LED do ponto em que parou: pisca branco e vermelho no começo da falha, depois fica vermelho. */
function failColor(f: number, k: number, palette: TrackPalette): Rgb {
  if (f < 6 && tapeNoise(f * 3 + k) < 0.5) return palette.white;
  return palette.red;
}
