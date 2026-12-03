/**
 * A capa grande do acompanhamento (ADR 0026, PR 3 da #129): os quadros do painel em cada momento
 * da espera. Funções puras (de um instante para as cores de cada LED, linha a linha); quem anima
 * é a cena da tela (`features/session/trackScene.ts`). Fórmulas do componente `R17-Painel` do
 * painel Impresso, com o tempo em "tiques" de 100 ms, como lá:
 * - **fila**: sequenciador de 16 passos (~200 ms por passo), semeado pelo id da sessão;
 * - **baixando**: "conectando" (uma luz indo e voltando na linha de baixo), "chegando" (as linhas
 *   acendem de baixo para cima com um sinal cinza) e "procurando a capa" (uma linha clara varre);
 * - **separando**: a capa acende (ADR 0021) e os recém-acesos brilham com a energia do trecho;
 * - **passagens**: `scatter` troca um quadro pelo outro LED a LED, espalhado, com um brilho curto;
 * - **falha**: o LED com defeito e a rachadura; **cancelada**: o painel desliga linha a linha.
 *
 * Desde a #146 o painel é de 48×48 (`PANEL_COUNT` LEDs) em todas as fases. O desenho do painel
 * Impresso (16×16) fica no espaço de **blocos**: o sequenciador, o sinal do download e a geometria
 * do defeito são calculados em células de 16×16 e `expandBlocks` as leva à grade de 48×48, cada
 * uma em 3×3 LEDs. A capa (separando, pronta, fantasma) é desenhada LED a LED na grade nova.
 */
import {
  BLOCK,
  LED_COUNT,
  LED_GRID,
  PANEL_COUNT,
  PANEL_GRID,
  PANEL_LED,
  ledColor,
  ledGray,
  litRanks,
  noise,
  signalColor,
  type Rgb,
} from './ledGrid';

export { noise, signalColor };
import { parseColor } from './waveGrid';

/** Um quadro: a cor de cada LED, linha a linha (2304 no painel; 256 nos quadros de blocos). */
export type Frame = Rgb[];

/** LEDs de um bloco (3×3): o que escala as contagens que o painel Impresso dá em LEDs de 16×16. */
export const AREA = BLOCK * BLOCK;

/** Um tique da cena: o relógio do painel (as fórmulas do desenho contam em tiques de 100 ms). */
export const TICK_MS = 100;

// --- Paleta ------------------------------------------------------------------------------

export interface TrackPalette {
  off: Rgb;
  white: Rgb;
  lit: Rgb;
  dim: Rgb;
  red: Rgb;
  dead: Rgb;
  stuckA: Rgb;
  stuckB: Rgb;
  crack: Rgb;
  seqStep: Rgb;
}

/** Tokens `--led-*` (tokens.css) que a cena lê; os valores aqui são só o reserva (jsdom). */
export const TRACK_TOKENS: Record<keyof TrackPalette, [string, Rgb]> = {
  off: ['--led-off', [34, 32, 27]],
  white: ['--led-white', [255, 250, 238]],
  lit: ['--led-lit', [236, 226, 204]],
  dim: ['--led-dim', [84, 80, 72]],
  red: ['--led-red', [236, 58, 46]],
  dead: ['--led-dead', [14, 13, 11]],
  stuckA: ['--led-stuck-a', [210, 40, 190]],
  stuckB: ['--led-stuck-b', [40, 210, 110]],
  crack: ['--led-crack', [120, 30, 24]],
  seqStep: ['--led-seq-step', [46, 92, 184]],
};

export function readTrackPalette(style: Pick<CSSStyleDeclaration, 'getPropertyValue'>) {
  const out = {} as TrackPalette;
  for (const [key, [token, fallback]] of Object.entries(TRACK_TOKENS))
    out[key as keyof TrackPalette] = parseColor(style.getPropertyValue(token)) ?? fallback;
  return out;
}

export const DEFAULT_PALETTE: TrackPalette = readTrackPalette({ getPropertyValue: () => '' });

// --- Ajudantes ---------------------------------------------------------------------------

export const mix = (from: Rgb, to: Rgb, f: number): Rgb => [
  from[0] + (to[0] - from[0]) * f,
  from[1] + (to[1] - from[1]) * f,
  from[2] + (to[2] - from[2]) * f,
];

function hsl(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

const luma = (c: Rgb) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

export const blank = (palette: TrackPalette, count = PANEL_COUNT): Frame =>
  Array.from({ length: count }, () => palette.off);

/** A célula de 16×16 (a do desenho do painel Impresso) a que o LED de 48×48 pertence. */
export function blockOf(led: number): number {
  const x = Math.floor((led % PANEL_GRID) / BLOCK);
  const y = Math.floor(Math.floor(led / PANEL_GRID) / BLOCK);
  return y * LED_GRID + x;
}

/** Um quadro de blocos (16×16) na grade do painel: cada célula vira 3×3 LEDs. */
export function expandBlocks(blocks: Frame): Frame {
  return Array.from(
    { length: PANEL_COUNT },
    (_, led) => blocks[blockOf(led)] ?? blocks[0] ?? [0, 0, 0],
  );
}

/** Pinta o bloco (célula de 16×16) inteiro de uma cor. */
function paintBlock(out: Frame, cell: number, color: Rgb): void {
  const x0 = (cell % LED_GRID) * BLOCK;
  const y0 = Math.floor(cell / LED_GRID) * BLOCK;
  for (let dy = 0; dy < BLOCK; dy++)
    for (let dx = 0; dx < BLOCK; dx++) out[(y0 + dy) * PANEL_GRID + x0 + dx] = color;
}

/** Semente de texto (FNV-1a), para o padrão da fila sair do id da sessão. */
export function textSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A ordem espalhada das passagens (a mesma para todas as músicas, como no painel). */
export const SCATTER_ORDER = litRanks(77, PANEL_COUNT);

// --- Fila: o sequenciador ----------------------------------------------------------------

/** Uma nota do padrão: passo (coluna), linha e camada (0 percussão, 1 melodia, 2 baixo). */
export interface Note {
  s: number;
  r: number;
  layer: 0 | 1 | 2;
}

/**
 * O padrão de 16 passos da música: uma melodia que passeia pelas notas de cima com pausas, o
 * baixo nos tempos (só quando é a próxima), a percussão na linha de baixo e um contratempo no alto.
 * Mesma sessão, mesmo padrão.
 */
export function sequencerPattern(seed: number): Note[] {
  const random = mulberry(seed);
  const notes: Note[] = [];
  let row = 5;
  for (let s = 0; s < LED_GRID; s++) {
    row = Math.max(2, Math.min(9, row + Math.round((random() - 0.5) * 4)));
    if (random() < 0.7) notes.push({ s, r: row, layer: 1 });
  }
  [0, 3, 6, 8, 11, 14].forEach((s, k) => notes.push({ s, r: 12 + (k % 2), layer: 2 }));
  [0, 4, 8, 12].forEach((s) => notes.push({ s, r: 15, layer: 0 }));
  [2, 6, 10, 14].forEach((s) => notes.push({ s, r: 0, layer: 1 }));
  return notes;
}

/** Tiques por passo do sequenciador (~200 ms). */
export const SEQ_TICKS = 2;

/**
 * Um quadro do sequenciador, em blocos de 16×16 (`expandBlocks` o leva ao painel). A cor segue a
 * altura da nota, como um analisador de espectro (rosa no agudo, violeta, azul, ciano, verde no
 * grave), e deriva devagar com o tempo. A coluna do passo varre o painel; a nota tocada clareia e apaga em ~4 passos. `next`: é a próxima (entra o baixo).
 * `fade` (0–1) tira a cor e a força (passagem para o download). `still`: "reduzir movimento",
 * o padrão parado, sem varredura.
 */
export function sequencerFrame({
  pattern,
  tick,
  next,
  fade = 0,
  still = false,
  palette,
}: {
  pattern: readonly Note[];
  tick: number;
  next: boolean;
  fade?: number;
  still?: boolean;
  palette: TrackPalette;
}): Frame {
  const { off, white } = palette;
  const out = blank(palette, LED_COUNT);
  const t = still ? 0 : tick;
  const step = still ? -1 : Math.floor(t / SEQ_TICKS) % LED_GRID;
  const hue = (r: number) => (((320 - r * 14 + t * 0.8) % 360) + 360) % 360;
  const grayish = (c: Rgb): Rgb => {
    const y = luma(c);
    return mix(c, [y, y, y], fade);
  };
  if (step >= 0)
    for (let y = 0; y < LED_GRID; y++)
      out[y * LED_GRID + step] = mix(off, palette.seqStep, 0.22 * (1 - fade));
  for (const { s, r, layer } of pattern) {
    if (layer === 2 && !next) continue;
    const base = hsl(hue(r), layer === 0 ? 0.75 : 0.9, layer === 2 ? 0.48 : 0.58);
    let c = mix(off, base, still ? 0.5 : 0.26);
    const since = step < 0 ? -1 : (step - s + LED_GRID) % LED_GRID;
    if (since === 0) c = mix(base, white, 0.45);
    else if (since > 0 && since < 4) c = mix(c, base, 1 - since / 4);
    const i = r * LED_GRID + s;
    out[i] = grayish(c);
    if (since === 0)
      for (const j of [i - LED_GRID, i + LED_GRID])
        if (j >= 0 && j < LED_COUNT) out[j] = grayish(mix(out[j] ?? off, base, 0.3));
  }
  return out;
}

// --- Baixando ----------------------------------------------------------------------------

export type DownloadMoment = 'connecting' | 'arriving' | 'cover';

/**
 * Baixando, em blocos de 16×16. `rows` (0–16) é o valor mostrado (já suavizado).
 * - conectando: só a linha de baixo, fraca, com uma luz indo e voltando (parada com `still`);
 * - chegando: as linhas acendem de baixo para cima com o sinal; a de cima brilha;
 * - procurando a capa: o painel cheio do sinal, com uma linha clara varrendo de cima para baixo.
 */
export function downloadFrame({
  moment,
  rows,
  tick,
  still = false,
  plain = false,
  palette,
}: {
  moment: DownloadMoment;
  rows: number;
  tick: number;
  still?: boolean;
  /** Só o sinal, sem a linha de cima brilhando (onde o download parou). */
  plain?: boolean;
  palette: TrackPalette;
}): Frame {
  const { off, white } = palette;
  const out = blank(palette, LED_COUNT);
  const last = (LED_GRID - 1) * LED_GRID;
  if (moment === 'connecting') {
    const k = Math.floor(tick / 1.2) % 30;
    const x0 = still ? -9 : k < 15 ? k : 30 - k;
    for (let x = 0; x < LED_GRID; x++) {
      const d = Math.abs(x - x0);
      const sig = signalColor(last + x);
      out[last + x] =
        d === 0
          ? mix(sig, white, 0.8)
          : d < 3
            ? mix(off, sig, 0.9 - d * 0.25)
            : mix(off, sig, 0.35);
    }
    return out;
  }
  const lit = moment === 'cover' ? LED_GRID : Math.ceil(Math.min(LED_GRID, Math.max(0, rows)));
  for (let y = 0; y < LED_GRID; y++) {
    const fromBottom = LED_GRID - 1 - y;
    if (fromBottom >= lit) continue;
    for (let x = 0; x < LED_GRID; x++) {
      let c = signalColor(y * LED_GRID + x);
      if (moment === 'arriving' && !plain && fromBottom === lit - 1)
        c = mix(c, white, 0.55 + (still ? 0 : 0.35 * noise(x + tick)));
      out[y * LED_GRID + x] = c;
    }
  }
  if (moment === 'cover' && !still) {
    const row = Math.floor(tick / 1.5) % 22;
    for (const [dy, f] of [
      [0, 0.5],
      [-1, 0.22],
      [-2, 0.08],
    ] as const) {
      const y = row + dy;
      if (y < 0 || y >= LED_GRID) continue;
      for (let x = 0; x < LED_GRID; x++)
        out[y * LED_GRID + x] = mix(out[y * LED_GRID + x] ?? off, white, f);
    }
  }
  return out;
}

/** O painel inteiro no sinal, em blocos de 16×16 (o começo da passagem para a separação). */
export function signalFrame(): Frame {
  return Array.from({ length: LED_COUNT }, (_, i) => signalColor(i));
}

// --- Separando ---------------------------------------------------------------------------

/** Quantos LEDs recém-acesos brilham com a energia (14 do painel de 16×16, em LEDs de 48×48). */
export const FRESH = 14 * AREA;

/**
 * Separando (ou pronta, com `lit` = `PANEL_COUNT`): a capa de 48×48 acende espalhada na ordem dela
 * (ADR 0021), e os recém-acesos clareiam com a energia `amp` (0–1) do trecho que está sendo
 * separado. Sem a capa (`pixels` nulo), o sinal (em blocos) faz o papel do cinza.
 */
export function separatingFrame({
  pixels,
  ranks,
  lit,
  amp,
  glow = true,
  palette,
}: {
  pixels: Uint8Array | null;
  ranks: Uint16Array;
  lit: number;
  amp: number;
  glow?: boolean;
  palette: TrackPalette;
}): Frame {
  const out: Frame = [];
  for (let i = 0; i < PANEL_COUNT; i++) {
    const rank = ranks[i] ?? PANEL_COUNT;
    const on = rank < lit;
    let c: Rgb;
    if (pixels) {
      const r = pixels[i * 3] ?? 0;
      const g = pixels[i * 3 + 1] ?? 0;
      const b = pixels[i * 3 + 2] ?? 0;
      c = on ? ledColor(r, g, b, PANEL_LED) : ledGray(r, g, b);
    } else {
      const sig = signalColor(blockOf(i));
      c = on ? mix(sig, palette.lit, 0.7) : sig;
    }
    if (on && glow && lit < PANEL_COUNT && lit - rank < FRESH)
      c = mix(c, palette.white, (1 - (lit - rank) / FRESH) * (0.15 + 0.75 * amp));
    out.push(c);
  }
  return out;
}

// --- Passagens ---------------------------------------------------------------------------

/**
 * Troca `from` por `to` LED a LED, espalhado na `order`, com um brilho curto na troca: `t` (0–1)
 * é o andamento da passagem. Fila → baixando (1,5 s), baixando → separando (1,6 s) e o conserto
 * do Tentar de novo (0,6 s) são esta mesma troca, com brilhos diferentes. `flash` é em LEDs do
 * painel (o do painel Impresso, em LEDs de 16×16, vezes `AREA`).
 */
export function scatter({
  from,
  to,
  t,
  order = SCATTER_ORDER,
  flash,
  amount,
  palette,
}: {
  from: Frame;
  to: Frame;
  t: number;
  order?: Uint16Array;
  flash: number;
  amount: number;
  palette: TrackPalette;
}): Frame {
  const gone = Math.round(Math.min(1, Math.max(0, t)) * to.length);
  return to.map((target, i) => {
    const rank = order[i] ?? 0;
    if (rank >= gone) return from[i] ?? palette.off;
    const age = gone - rank;
    if (age >= flash || gone >= to.length) return target;
    // Um LED que acende do nada brilha a partir de um cinza baixo, não do apagado.
    const lit = target === palette.off ? mix(palette.off, palette.white, 0.15) : target;
    return mix(lit, palette.white, amount * (1 - age / flash));
  });
}

/** "Reduzir movimento": a passagem vira um fade entre os dois quadros. */
export function fade(from: Frame, to: Frame, t: number): Frame {
  const f = Math.min(1, Math.max(0, t));
  return to.map((c, i) => mix(from[i] ?? c, c, f));
}

// --- Falha e cancelada -------------------------------------------------------------------

/** Tiques da falha: o defeito pisca (0,6 s), a rachadura corre (1,6 s), depois assenta. */
export const FAIL_BLINK = 6;
export const FAIL_SETTLE = 22;
/** A rachadura pisca a cada ~3 s (por 2 tiques). */
export const FAIL_PERIOD = 30;
/** Um tique depois de assentar, fora da piscada: o estado final, parado. */
export const FAIL_FINAL = FAIL_SETTLE + 1;
/** A cancelada desliga duas linhas por tique (~0,8 s). */
export const SHUTDOWN_TICKS = 8.5;

/**
 * O bloco (célula de 16×16) com defeito na falha da separação: o do último LED aceso (ou o do
 * meio, sem LED aceso).
 */
export function separationDefect(ranks: Uint16Array, lit: number): number {
  if (lit > 0) for (let i = 0; i < PANEL_COUNT; i++) if (ranks[i] === lit - 1) return blockOf(i);
  return 120;
}

/** O bloco com defeito na falha do download: um da linha de cima das que chegaram. */
export function downloadDefect(rowsLit: number): number {
  const top = LED_GRID - Math.max(1, rowsLit);
  return top * LED_GRID + 6 + Math.floor(noise(rowsLit) * 4);
}

/** A piscada da rachadura assentada está acesa neste tique? */
export function crackBlink(f: number): boolean {
  return f > FAIL_SETTLE && f % FAIL_PERIOD < 2;
}

/**
 * O defeito, `f` tiques depois da falha. Ele pisca sem ritmo (branco, vermelho, apagado);
 * depois uma rachadura de LEDs mortos corre pela coluna dele, com vizinhos presos em magenta ou
 * verde; ao assentar o painel perde força, o defeito fica preso em vermelho e a rachadura pisca
 * a cada ~3 s. `defect` é uma célula de 16×16: o defeito, a rachadura e os presos são blocos 3×3.
 */
export function breakdownFrame({
  base,
  defect,
  f,
  palette,
}: {
  base: Frame;
  defect: number;
  f: number;
  palette: TrackPalette;
}): Frame {
  const out = base.slice();
  const { white, red, dead, off } = palette;
  if (f < FAIL_BLINK) {
    paintBlock(out, defect, [white, red, dead, red][Math.floor(noise(f * 3 + 1) * 4)] ?? red);
    return out;
  }
  const dx = defect % LED_GRID;
  const dy = Math.floor(defect / LED_GRID);
  const grow = Math.min(LED_GRID, f - FAIL_BLINK);
  const crack = new Set<number>();
  for (const dir of [-1, 1]) {
    let x = dx;
    for (let k = 1; k <= grow; k++) {
      x = Math.max(
        0,
        Math.min(LED_GRID - 1, x + Math.round((noise(k * 13 + dir * 7 + dx) - 0.5) * 2.2)),
      );
      const y = dy + dir * k;
      if (y >= 0 && y < LED_GRID) crack.add(y * LED_GRID + x);
    }
  }
  const settled = f > FAIL_SETTLE;
  const blink = crackBlink(f);
  if (settled) for (let i = 0; i < PANEL_COUNT; i++) out[i] = mix(out[i] ?? off, off, 0.42);
  for (const i of crack) {
    paintBlock(out, i, blink ? palette.crack : dead);
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= LED_COUNT || crack.has(j)) continue;
      if (Math.floor(j / LED_GRID) !== Math.floor(i / LED_GRID)) continue;
      const n = noise(j * 5 + 2);
      if (n < 0.14) paintBlock(out, j, palette.stuckA);
      else if (n < 0.24) paintBlock(out, j, palette.stuckB);
    }
  }
  paintBlock(out, defect, blink ? white : red);
  return out;
}

/**
 * Cancelada: o painel desliga de propósito, linha a linha de cima para baixo (~0,8 s, em linhas
 * de blocos, como no painel Impresso), e sobra um fantasma fraco da capa (ou nada, sem capa). Sem
 * vermelho.
 */
export function shutdownFrame({
  base,
  pixels,
  f,
  palette,
}: {
  base: Frame;
  pixels: Uint8Array | null;
  f: number;
  palette: TrackPalette;
}): Frame {
  const off = f * 2;
  return base.map((c, i) => {
    const y = Math.floor(Math.floor(i / PANEL_GRID) / BLOCK);
    const ghost = pixels
      ? mix(
          palette.off,
          ledGray(pixels[i * 3] ?? 0, pixels[i * 3 + 1] ?? 0, pixels[i * 3 + 2] ?? 0),
          0.22,
        )
      : palette.off;
    if (y < off - 1) return ghost;
    if (y < off + 1) return mix(c, palette.white, 0.5);
    return c;
  });
}
