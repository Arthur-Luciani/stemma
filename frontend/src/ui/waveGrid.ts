/**
 * Fita e ondas em LED (ADR 0026): dos peaks aos LEDs de cada coluna. Funções puras; quem
 * desenha é o `LedWave`. Fórmulas dos componentes "Fita de LED" e "Onda em LED" do painel
 * Impresso (artboards R17-Fita e R18-OndaLed):
 * - **pilha**: a altura da coluna é a energia da mistura; de baixo para cima, voz, bateria,
 *   baixo e outros, cada um na proporção do seu peak naquele ponto;
 * - **faixa**: um stem só, com a altura do peak dele;
 * - **a mixagem muda o brilho, nunca a forma**: a forma sai só dos peaks; o brilho de cada stem
 *   (0 = fantasma, 1 = normal, > 1 clareia) só escolhe a cor.
 */
import type { Stem } from '../api/types';
import { STEMS } from '../audio/stems';
import { resamplePeaks } from '../audio/peaks';

/** Vão entre os LEDs (px): o LED é quadrado e o resto é o fundo `--led-back`. */
export const LED_GAP = 1;
/** Margem do painel (px) em volta dos LEDs. */
export const LED_PAD = 4;
/** Duração da transição de brilho (mudar o volume, o mudo, o solo ou o preset). */
export const BRIGHTNESS_MS = 150;
/** Abaixo desta energia (0–1) a coluna fica apagada; acima, tem pelo menos 1 LED. */
export const MIN_LEVEL = 0.03;

export type Rgb = readonly [number, number, number];

// --- Tamanho -----------------------------------------------------------------------------

export interface LedLayout {
  cols: number;
  rows: number;
  cell: number;
  /** Canto do primeiro LED (px de CSS): a grade fica centralizada na sobra. */
  x0: number;
  y0: number;
}

/**
 * Quantas colunas e linhas cabem. Sem `rows`, as linhas preenchem a altura; com `rows`, a
 * altura é a de `ledHeight(rows, cell)` e a grade começa na margem.
 */
export function ledLayout(
  width: number,
  height: number,
  { cell, rows }: { cell: number; rows?: number },
): LedLayout {
  const pitch = cell + LED_GAP;
  const fit = (size: number) => Math.max(0, Math.floor((size - 2 * LED_PAD + LED_GAP) / pitch));
  const cols = fit(width);
  const lines = rows ?? fit(height);
  const used = (count: number) => Math.max(0, count * pitch - LED_GAP);
  return {
    cols,
    rows: lines,
    cell,
    x0: Math.round((width - used(cols)) / 2),
    y0: Math.round((height - used(lines)) / 2),
  };
}

/** Altura (px de CSS) do painel com `rows` linhas de LED. */
export function ledHeight(rows: number, cell: number): number {
  return rows * (cell + LED_GAP) - LED_GAP + 2 * LED_PAD;
}

/**
 * Retângulo de um LED em px de dispositivo. As posições saem do passo em px de CSS e são
 * arredondadas uma a uma (com DPR fracionário, 1,5 ou 2,625, a grade continua do tamanho do
 * canvas, sem cortar as últimas colunas); o vão entre dois LEDs nunca fica abaixo de 1 px.
 */
export function ledRect(
  layout: LedLayout,
  col: number,
  row: number,
  dpr: number,
): { x: number; y: number; size: number } {
  const pitch = layout.cell + LED_GAP;
  const edge = (start: number) => {
    const from = Math.round(start * dpr);
    const next = Math.round((start + pitch) * dpr);
    const to = Math.round((start + layout.cell) * dpr);
    return { from, size: Math.max(1, Math.min(to - from, next - from - 1)) };
  };
  const horizontal = edge(layout.x0 + col * pitch);
  const vertical = edge(layout.y0 + row * pitch);
  return { x: horizontal.from, y: vertical.from, size: Math.min(horizontal.size, vertical.size) };
}

// --- Forma: alturas e pilha --------------------------------------------------------------

/** O que acende em uma posição da coluna: a cor de um stem, o neutro ou nada. */
export type WaveCell = Stem | 'lit' | null;

export type StemPeaksMap = Partial<Record<Stem, readonly number[]>>;

export interface WaveShape {
  mode: 'stack' | 'lane';
  peaks?: StemPeaksMap | null;
  /** Energia da mistura (peaks do áudio baixado), para a forma antes de os stems existirem. */
  energy?: readonly number[] | null;
  /** Modo faixa: o stem desenhado. */
  stem?: Stem;
  /**
   * Modo pilha: só a camada deste stem acende (as outras ficam vazias, sem mudar a forma). É a
   * camada que se descola da fita na passagem Pronta → mixer do PC.
   */
  only?: Stem;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

/** Altura em LEDs de uma energia 0–1: ao menos 1 acima do mínimo, 0 abaixo dele. */
export function levelHeight(level: number, rows: number): number {
  const e = clamp01(level);
  if (e < MIN_LEVEL || rows <= 0) return 0;
  return Math.min(rows, Math.max(1, Math.round(e * rows)));
}

/** Os stems que têm peaks, na ordem de `STEMS`. */
function present(peaks: StemPeaksMap | null | undefined): Stem[] {
  return STEMS.filter((stem) => (peaks?.[stem]?.length ?? 0) > 0);
}

/** Energia por coluna, no máximo 1 (normalizada pelo ponto mais forte, como o `mixPeaks`). */
function normalized(values: readonly number[]): number[] {
  const max = Math.max(0, ...values);
  return max > 0 ? values.map((v) => clamp01(v / max)) : values.map(() => 0);
}

/**
 * A forma: para cada coluna, os LEDs de baixo para cima (`cells[0]` é o de baixo). Sem peaks, tudo
 * apagado (a fita "sem forma"). **Não depende do brilho.**
 *
 * Pilha: a altura vem de `energy` (se houver) ou da soma dos stems; cada stem ocupa
 * `round(acumulado + parte × altura)` LEDs na ordem voz, bateria, baixo, outros. Com `energy` e
 * só parte dos stems (os últimos ~8% da separação), o que falta fica no neutro, supondo que
 * cada stem ausente tenha a média dos presentes: a forma não muda quando o resto chega.
 */
export function waveColumns(shape: WaveShape, cols: number, rows: number): WaveCell[][] {
  const empty = (): WaveCell[] => new Array<WaveCell>(Math.max(0, rows)).fill(null);
  if (cols <= 0 || rows <= 0) return [];

  if (shape.mode === 'lane') {
    const stem = shape.stem;
    const source = stem ? shape.peaks?.[stem] : undefined;
    const levels = source?.length ? resamplePeaks(source, cols) : [];
    return Array.from({ length: cols }, (_, c) => {
      const out = empty();
      const height = stem ? levelHeight(levels[c] ?? 0, rows) : 0;
      for (let k = 0; k < height; k++) out[k] = stem ?? null;
      return out;
    });
  }

  const stems = present(shape.peaks);
  const byStem = stems.map((stem) => resamplePeaks(shape.peaks?.[stem] ?? [], cols));
  const sum = Array.from({ length: cols }, (_, c) =>
    byStem.reduce((t, row) => t + (row[c] ?? 0), 0),
  );
  const hasEnergy = (shape.energy?.length ?? 0) > 0;
  const energy = hasEnergy ? normalized(resamplePeaks(shape.energy ?? [], cols)) : normalized(sum);
  // Só com `energy` a parte dos stems ausentes fica no neutro; sem ela, os presentes ocupam tudo.
  const owned = hasEnergy ? stems.length / STEMS.length : 1;

  return Array.from({ length: cols }, (_, c) => {
    const out = empty();
    const height = levelHeight(energy[c] ?? 0, rows);
    const total = sum[c] ?? 0;
    let acc = 0;
    if (total > 0) {
      stems.forEach((stem, i) => {
        const part = (((byStem[i] ?? [])[c] ?? 0) / total) * owned * height;
        const from = Math.round(acc);
        acc += part;
        if (shape.only && shape.only !== stem) return;
        for (let k = from; k < Math.round(acc); k++) out[k] = stem;
      });
    }
    if (shape.only) return out;
    for (let k = Math.round(acc); k < height; k++) out[k] = 'lit';
    return out;
  });
}

// --- Loop e rascunho ----------------------------------------------------------------------

export interface LedLoop {
  a: number;
  b: number;
}

/**
 * Quanto cada coluna está acesa (1) ou apagada até o fantasma (0) pelo tempo (ADR 0027): com um
 * trecho (o loop, ou o rascunho do começo até o cursor), só as colunas dele ficam acesas, o resto
 * não vai tocar. Sem trecho (ou sem duração), tudo aceso.
 */
export function litColumns(
  lit: LedLoop | null | undefined,
  duration: number,
  cols: number,
): number[] {
  const n = Math.max(0, cols);
  if (!lit || !(duration > 0) || !(lit.b >= lit.a)) return new Array<number>(n).fill(1);
  const a = lit.a / duration;
  const b = lit.b / duration;
  return Array.from({ length: n }, (_, c) => {
    const x = (c + 0.5) / n;
    return x >= a && x <= b ? 1 : 0;
  });
}

/** Um passo da transição de apagar/acender colunas, `t` de 0 a 1. */
export function stepLit(from: readonly number[], to: readonly number[], t: number): number[] {
  if (from.length !== to.length) return [...to];
  const f = clamp01(t);
  return to.map((v, c) => (from[c] ?? v) + (v - (from[c] ?? v)) * f);
}

export const sameLit = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((v, c) => v === b[c]);

/**
 * Só o pedaço [a, b] (s) da música: a mini onda de cada trecho na lista. Corta os peaks de cada
 * stem na mesma proporção; sem janela ou sem duração, os peaks como vieram.
 */
export function windowPeaks(
  peaks: StemPeaksMap | null | undefined,
  window: LedLoop | null | undefined,
  duration: number,
): StemPeaksMap | null {
  if (!peaks) return null;
  if (!window || !(duration > 0)) return peaks;
  const from = Math.max(0, Math.min(1, window.a / duration));
  const to = Math.max(from, Math.min(1, window.b / duration));
  const out: StemPeaksMap = {};
  for (const stem of STEMS) {
    const values = peaks[stem];
    if (!values?.length) continue;
    const start = Math.floor(from * values.length);
    const end = Math.max(start + 1, Math.ceil(to * values.length));
    out[stem] = values.slice(start, Math.min(values.length, end));
  }
  return out;
}

// --- Brilho e cor ------------------------------------------------------------------------

export type Gains = Record<Stem, number>;

/** Brilho de cada stem; o que não vem fica em 1 (normal). */
export function normalizeGains(brightness?: Partial<Record<Stem, number>> | null): Gains {
  const pick = (stem: Stem) => {
    const value = brightness?.[stem];
    return value === undefined || !Number.isFinite(value) ? 1 : Math.max(0, value);
  };
  return { vocals: pick('vocals'), drums: pick('drums'), bass: pick('bass'), other: pick('other') };
}

export function sameGains(a: Gains, b: Gains): boolean {
  return STEMS.every((stem) => a[stem] === b[stem]);
}

/** Um passo da transição de brilho, `t` de 0 a 1 (linear, como no painel). */
export function stepGains(from: Gains, to: Gains, t: number): Gains {
  const f = clamp01(t);
  const at = (stem: Stem) => from[stem] + (to[stem] - from[stem]) * f;
  return { vocals: at('vocals'), drums: at('drums'), bass: at('bass'), other: at('other') };
}

export interface LedPalette {
  back: Rgb;
  off: Rgb;
  lit: Rgb;
  white: Rgb;
  stems: Record<Stem, Rgb>;
}

const mix = (from: Rgb, to: Rgb, f: number): Rgb => [
  from[0] + (to[0] - from[0]) * f,
  from[1] + (to[1] - from[1]) * f,
  from[2] + (to[2] - from[2]) * f,
];

/**
 * Cor de um stem para o brilho `gain`: ≤ 0,02 é o fantasma (um resto da cor sobre o LED apagado),
 * até 1 sobe de 30% a 100% da cor, e acima de 1 clareia até metade do caminho para o branco.
 */
export function stemShade(stem: Stem, gain: number, palette: LedPalette): Rgb {
  const color = palette.stems[stem];
  if (gain <= 0.02) return mix(palette.off, color, 0.14);
  if (gain <= 1) return mix(palette.off, color, 0.3 + 0.7 * gain);
  return mix(color, palette.white, Math.min(0.5, (gain - 1) * 0.8));
}

/**
 * Cor de um LED: apagado, ou aceso (cor do stem no brilho atual, ou o neutro). `lit` é o quanto a
 * coluna está acesa pelo tempo (`litColumns`): em 0, fora do loop, o LED fica no fantasma, como
 * um stem mudo (a regra da ADR 0026 aplicada ao tempo).
 */
export function cellColor(cell: WaveCell, lit: number, gains: Gains, palette: LedPalette): Rgb {
  if (cell === null) return palette.off;
  const f = clamp01(lit);
  if (cell === 'lit') return mix(mix(palette.off, palette.lit, 0.14), palette.lit, f);
  return stemShade(cell, gains[cell] * f, palette);
}

export const rgbString = ([r, g, b]: Rgb): string =>
  `rgb(${String(Math.round(r))},${String(Math.round(g))},${String(Math.round(b))})`;

/** `#rgb`, `#rrggbb` ou `rgb(r, g, b)` → cor; `null` se não for nenhum deles. */
export function parseColor(value: string): Rgb | null {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)?.[1];
  if (hex) {
    const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as unknown as Rgb;
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(text);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** Os tokens `--led-*` (tokens.css) que o canvas lê; o que faltar vira cinza (visível, não some). */
export const PALETTE_TOKENS = {
  back: '--led-back',
  off: '--led-off',
  lit: '--led-lit',
  white: '--led-white',
  vocals: '--led-vocals',
  drums: '--led-drums',
  bass: '--led-bass',
  other: '--led-other',
} as const;

const MISSING: Rgb = [128, 128, 128];

export function readPalette(style: Pick<CSSStyleDeclaration, 'getPropertyValue'>): LedPalette {
  const read = (token: string): Rgb => parseColor(style.getPropertyValue(token)) ?? MISSING;
  return {
    back: read(PALETTE_TOKENS.back),
    off: read(PALETTE_TOKENS.off),
    lit: read(PALETTE_TOKENS.lit),
    white: read(PALETTE_TOKENS.white),
    stems: {
      vocals: read(PALETTE_TOKENS.vocals),
      drums: read(PALETTE_TOKENS.drums),
      bass: read(PALETTE_TOKENS.bass),
      other: read(PALETTE_TOKENS.other),
    },
  };
}
