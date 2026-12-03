/**
 * Capa em painel de LED (ADR 0021): do ícone que vem do servidor (16×16 RGB cru, base64) às
 * cores de cada LED. Funções puras; quem desenha é o `LedCover`.
 *
 * Fórmulas do componente "Capa em LED" do painel Impresso:
 * - em cor: saturação reforçada (×1,45 em volta da luz) e brilho ×1,12, reduzidos a 7 níveis
 *   por canal; o quase preto vira LED apagado;
 * - em cinza: 70 + 0,7 × luminância da cor original;
 * - acender: os LEDs ganham cor espalhados, numa ordem que depende só da capa; os últimos 4%
 *   acesos clareiam até 45% (o recém-aceso brilha e assenta).
 */

export const LED_GRID = 16;
export const LED_COUNT = LED_GRID * LED_GRID;

export type Rgb = readonly [number, number, number];

/** LED apagado: as regiões pretas da capa (cor do "hardware", igual nos dois temas). */
export const LED_OFF: Rgb = [34, 32, 27];

const LEVELS = 6; // 7 níveis: 0..6
const SATURATION = 1.45;
const BRIGHTNESS = 1.12;
const OFF_LUMA = 16;
const FRESH_SHARE = 0.04;
const GLOW_MAX = 0.45;

export function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Ícone do servidor → bytes RGB (768); `null` se não veio ou está malformado. */
export function decodeCover(cover: string | null | undefined): Uint8Array | null {
  if (!cover) return null;
  let binary: string;
  try {
    binary = atob(cover);
  } catch {
    return null;
  }
  if (binary.length !== LED_COUNT * 3) return null;
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const clamp = (value: number) => Math.max(0, Math.min(255, value));
const quantize = (value: number) => Math.round((value / 255) * LEVELS) * (255 / LEVELS);

/** O painel grande (porta, #68) não clareia como o ícone e apaga mais cedo, como no painel. */
const PANEL = { brightness: 1, off: 30 } as const;

export function ledColor(
  r: number,
  g: number,
  b: number,
  { brightness = BRIGHTNESS, off = OFF_LUMA }: { brightness?: number; off?: number } = {},
): Rgb {
  const light = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
  const boost = (c: number) => quantize(clamp((light + (c - light) * SATURATION) * brightness));
  const out: Rgb = [boost(r), boost(g), boost(b)];
  return luma(...out) < off ? LED_OFF : out;
}

/** Grade de LEDs pronta para desenhar: colunas, linhas e os bytes RGB crus, linha a linha. */
export interface LedGrid {
  cols: number;
  rows: number;
  pixels: Uint8Array;
}

/** Painel do servidor (48×48 ou 60×34) → grade; `null` se malformado. */
export function decodePanel(
  panel: { cols: number; rows: number; rgb: string } | null | undefined,
): LedGrid | null {
  if (!panel || panel.cols <= 0 || panel.rows <= 0) return null;
  let binary: string;
  try {
    binary = atob(panel.rgb);
  } catch {
    return null;
  }
  if (binary.length !== panel.cols * panel.rows * 3) return null;
  const pixels = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) pixels[i] = binary.charCodeAt(i);
  return { cols: panel.cols, rows: panel.rows, pixels };
}

/** Cores do painel grande (sempre em cor), linha a linha. */
export function panelColors({ pixels, cols, rows }: LedGrid): string[] {
  const out: string[] = [];
  for (let cell = 0; cell < cols * rows; cell++) {
    const [r, g, b] = ledColor(
      pixels[cell * 3] ?? 0,
      pixels[cell * 3 + 1] ?? 0,
      pixels[cell * 3 + 2] ?? 0,
      PANEL,
    );
    out.push(`rgb(${String(r)},${String(g)},${String(b)})`);
  }
  return out;
}

export function ledGray(r: number, g: number, b: number): Rgb {
  const y = 70 + luma(r, g, b) * 0.7;
  return [y, y, y];
}

/** Semente da ordem de acender: FNV-1a do próprio ícone (mesma capa, mesma ordem). */
export function coverSeed(cover: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < cover.length; i++) {
    hash ^= cover.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Posição de cada LED na fila de acender (embaralhamento Fisher–Yates com mulberry32). */
export function litRanks(seed: number, count = LED_COUNT): Uint16Array {
  let state = seed | 0;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j] ?? 0, order[i] ?? 0];
  }
  const ranks = new Uint16Array(count);
  order.forEach((cell, position) => {
    ranks[cell] = position;
  });
  return ranks;
}

/** Quantos LEDs acesos para o progresso (0–1). */
export function litCount(lit: number, count = LED_COUNT): number {
  return Math.round(Math.min(1, Math.max(0, lit)) * count);
}

/** Brilho extra (0–0,45) de um LED aceso há pouco; 0 se apagado ou já assentado. */
export function glowAmount(rank: number, lit: number, count = LED_COUNT): number {
  if (rank >= lit) return 0;
  const fresh = Math.max(1, count * FRESH_SHARE);
  const age = lit - rank;
  return age < fresh ? (1 - age / fresh) * GLOW_MAX : 0;
}

export type LedMode = 'color' | 'gray';

/** Ruído fixo por índice (0–1): o mesmo LED tem sempre o mesmo valor (painel Impresso, R17). */
export function noise(i: number): number {
  const x = Math.sin(i * 78.233 + 1.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * O "sinal" cinza do download (ADR 0026): um valor fixo por LED, o mesmo na capa grande da
 * espera e no ícone pequeno.
 */
export function signalColor(cell: number): Rgb {
  const g = 90 + 70 * noise(cell);
  return [g, g * 0.98, g * 0.93];
}

/** O vermelho do LED com defeito (o token `--led-red`; aqui o reserva, sem CSS). */
export const LED_RED: Rgb = [236, 58, 46];

/** O LED com defeito do ícone pequeno: o primeiro a acender, fixo por capa. */
export function defectCell(ranks: Uint16Array | null): number {
  if (ranks) for (let i = 0; i < LED_COUNT; i++) if (ranks[i] === 0) return i;
  return 120;
}

export interface LedFrame {
  pixels: Uint8Array;
  mode: LedMode;
  /** Só no cinza: quantos LEDs já acenderam (com `ranks`); `null` = nenhum. */
  lit: number | null;
  ranks: Uint16Array | null;
  glow: boolean;
  /** Baixando (ícone pequeno): quantas linhas, de baixo para cima, já têm o sinal; o resto apaga. */
  signal?: number | null;
  /** Falha (ícone pequeno): o LED preso em vermelho. */
  defect?: number | null;
  red?: Rgb;
}

/** Cor de cada LED (`rgb(...)`), linha a linha. */
export function ledColors({
  pixels,
  mode,
  lit,
  ranks,
  glow,
  signal = null,
  defect = null,
  red = LED_RED,
}: LedFrame): string[] {
  const out: string[] = [];
  const rgbText = (c: Rgb) =>
    `rgb(${String(Math.round(c[0]))},${String(Math.round(c[1]))},${String(Math.round(c[2]))})`;
  for (let cell = 0; cell < LED_COUNT; cell++) {
    if (cell === defect) {
      out.push(rgbText(red));
      continue;
    }
    if (signal !== null) {
      const fromBottom = LED_GRID - 1 - Math.floor(cell / LED_GRID);
      out.push(rgbText(fromBottom < signal ? signalColor(cell) : LED_OFF));
      continue;
    }
    const r = pixels[cell * 3] ?? 0;
    const g = pixels[cell * 3 + 1] ?? 0;
    const b = pixels[cell * 3 + 2] ?? 0;
    const rank = ranks?.[cell] ?? LED_COUNT;
    const on = mode === 'color' || (lit !== null && rank < lit);
    let rgb = on ? ledColor(r, g, b) : ledGray(r, g, b);
    // Tudo aceso (100%), nada mais brilha: o painel assenta.
    if (on && mode === 'gray' && glow && lit !== null && lit < LED_COUNT) {
      const f = glowAmount(rank, lit);
      if (f > 0)
        rgb = [
          rgb[0] + (255 - rgb[0]) * f,
          rgb[1] + (255 - rgb[1]) * f,
          rgb[2] + (255 - rgb[2]) * f,
        ];
    }
    out.push(rgbText(rgb));
  }
  return out;
}
