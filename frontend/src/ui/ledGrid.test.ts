import {
  LED_COUNT,
  LED_OFF,
  PANEL_COUNT,
  coverSeed,
  coverSquare,
  decodeCover,
  decodePanel,
  glowAmount,
  iconToPanel,
  ledColor,
  ledColors,
  ledGray,
  litCount,
  litRanks,
} from './ledGrid';
import { panelOf, solidCover, solidPanel } from '../test/fixtures';

describe('decodeCover', () => {
  it('lê os 768 bytes do ícone', () => {
    const pixels = decodeCover(solidCover(10, 20, 30));
    expect(pixels).toHaveLength(LED_COUNT * 3);
    expect(Array.from(pixels?.slice(0, 3) ?? [])).toEqual([10, 20, 30]);
  });

  it('sem capa, malformada ou do tamanho errado → null', () => {
    expect(decodeCover(null)).toBeNull();
    expect(decodeCover('')).toBeNull();
    expect(decodeCover('não é base64!')).toBeNull();
    expect(decodeCover(btoa('abc'))).toBeNull();
  });
});

describe('cor do LED', () => {
  it('reforça a cor e reduz a 7 níveis por canal', () => {
    const levels = [0, 42.5, 85, 127.5, 170, 212.5, 255];
    const [r, g, b] = ledColor(200, 60, 40);
    for (const channel of [r, g, b]) expect(levels).toContain(channel);
    // Mais saturada que a original: o vermelho sobe, o verde cai.
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(60);
  });

  it('região quase preta vira LED apagado', () => {
    expect(ledColor(5, 5, 5)).toEqual(LED_OFF);
    expect(ledColor(0, 0, 0)).toEqual(LED_OFF);
  });

  it('cinza vem da luminância da cor original', () => {
    expect(ledGray(0, 0, 0)).toEqual([70, 70, 70]);
    const [y] = ledGray(255, 255, 255);
    expect(y).toBeCloseTo(70 + 255 * 0.7);
  });
});

describe('ordem de acender', () => {
  it('é uma permutação de todos os LEDs', () => {
    const ranks = litRanks(coverSeed(solidCover(1, 2, 3)));
    expect(new Set(ranks).size).toBe(LED_COUNT);
    expect(Math.max(...ranks)).toBe(LED_COUNT - 1);
  });

  it('a mesma capa acende sempre na mesma ordem; outra capa, em outra', () => {
    const a = solidCover(200, 30, 40);
    const b = solidCover(20, 60, 200);
    expect(Array.from(litRanks(coverSeed(a)))).toEqual(Array.from(litRanks(coverSeed(a))));
    expect(Array.from(litRanks(coverSeed(a)))).not.toEqual(Array.from(litRanks(coverSeed(b))));
  });

  it('é espalhada, não em varredura', () => {
    const ranks = litRanks(coverSeed(solidCover(9, 9, 9)));
    // Os 16 primeiros a acender não são a primeira linha.
    const first = Array.from(ranks.keys()).filter((cell) => (ranks[cell] ?? 0) < 16);
    expect(first.some((cell) => cell >= 16)).toBe(true);
  });

  it('acende na proporção do progresso', () => {
    expect(litCount(0)).toBe(0);
    expect(litCount(0.5)).toBe(128);
    expect(litCount(1)).toBe(LED_COUNT);
    expect(litCount(1.4)).toBe(LED_COUNT);
    expect(litCount(-1)).toBe(0);
  });

  it('o recém-aceso brilha e assenta', () => {
    expect(glowAmount(99, 100)).toBeCloseTo(0.45 * (1 - 1 / (LED_COUNT * 0.04)));
    expect(glowAmount(50, 100)).toBe(0);
    expect(glowAmount(100, 100)).toBe(0); // ainda apagado
  });
});

describe('ledColors', () => {
  const cover = solidCover(200, 30, 40);
  const pixels = decodeCover(cover) ?? new Uint8Array();
  const ranks = litRanks(coverSeed(cover));
  const color = `rgb(${ledColor(200, 30, 40).map(Math.round).join(',')})`;

  it('pronta: todos em cor', () => {
    const out = ledColors({ pixels, mode: 'color', lit: null, ranks, glow: true });
    expect(new Set(out)).toEqual(new Set([color]));
  });

  it('cinza sem progresso: nenhum aceso', () => {
    const out = ledColors({ pixels, mode: 'gray', lit: null, ranks, glow: true });
    expect(out).not.toContain(color);
  });

  it('separando: só os N primeiros da ordem ganham cor (sem brilho, a cor pura)', () => {
    const out = ledColors({ pixels, mode: 'gray', lit: 64, ranks, glow: false });
    expect(out.filter((c) => c === color)).toHaveLength(64);
    out.forEach((c, cell) => {
      expect(c === color).toBe((ranks[cell] ?? 0) < 64);
    });
  });

  it('a 100% nenhum LED brilha: todos na cor pura', () => {
    const out = ledColors({ pixels, mode: 'gray', lit: LED_COUNT, ranks, glow: true });
    expect(new Set(out)).toEqual(new Set([color]));
  });

  it('com brilho, os últimos acesos ficam mais claros', () => {
    const out = ledColors({ pixels, mode: 'gray', lit: 64, ranks, glow: true });
    const newest = ranks.indexOf(63);
    const oldest = ranks.indexOf(0);
    expect(out[oldest]).toBe(color);
    expect(out[newest]).not.toBe(color);
  });
});

describe('capa do painel grande (#146)', () => {
  const grid = (panel: ReturnType<typeof panelOf>) => decodePanel(panel);

  it('o painel de 48×48 passa direto', () => {
    const panel = grid(solidPanel(10, 20, 30));
    expect(coverSquare(panel)).toBe(panel);
    expect(PANEL_COUNT).toBe(48 * 48);
  });

  it('o largo (60×34) vira o quadrado do meio (colunas 13..46), ampliado para 48×48', () => {
    // A cor depende da coluna do painel largo: a de fora do quadrado do meio não pode aparecer.
    const wide = grid(panelOf((x) => (x < 13 || x > 46 ? [255, 0, 0] : [0, x * 4, 0]), 60, 34));
    const square = coverSquare(wide);
    expect(square).not.toBeNull();
    expect([square?.cols, square?.rows]).toEqual([48, 48]);
    expect(square?.pixels).toHaveLength(PANEL_COUNT * 3);
    const px = square?.pixels ?? new Uint8Array();
    const reds = Array.from({ length: PANEL_COUNT }, (_, i) => px[i * 3] ?? 0);
    expect(Math.max(...reds)).toBe(0);
    // A borda do quadrado é a coluna 13 (e a 46) do painel largo; o meio, a interpolação delas.
    expect(px[1]).toBe(13 * 4);
    expect(px[47 * 3 + 1]).toBe(46 * 4);
    const mid = px[24 * 3 + 1] ?? 0;
    expect(mid).toBeGreaterThan(13 * 4);
    expect(mid).toBeLessThan(46 * 4);
  });

  it('a ampliação é suave (média ponderada) e não inventa cor fora das vizinhas', () => {
    const wide = grid(panelOf((x) => (x % 2 ? [200, 200, 200] : [0, 0, 0]), 60, 34));
    const px = coverSquare(wide)?.pixels ?? new Uint8Array();
    expect(Math.min(...px)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...px)).toBeLessThanOrEqual(200);
  });

  it('formato desconhecido → null', () => {
    expect(coverSquare(null)).toBeNull();
    expect(coverSquare(grid(solidPanel(1, 2, 3, 40, 40)))).toBeNull();
  });

  it('o ícone 16×16 em 48×48, em blocos de 3×3 (só se o painel falhar)', () => {
    const icon = decodeCover(solidCover(9, 8, 7)) ?? new Uint8Array();
    icon.set([200, 100, 50], 3); // o LED (1, 0)
    const big = iconToPanel(icon);
    expect([big.cols, big.rows]).toEqual([48, 48]);
    for (const led of [3, 4, 5, 51, 52, 53, 99, 100, 101])
      expect([...big.pixels.slice(led * 3, led * 3 + 3)]).toEqual([200, 100, 50]);
    expect([...big.pixels.slice(6 * 3, 6 * 3 + 3)]).toEqual([9, 8, 7]);
  });

  it('a ordem de acender do painel é uma permutação dos 2304 LEDs, estável e espalhada', () => {
    const seed = coverSeed(solidCover(1, 2, 3));
    const ranks = litRanks(seed, PANEL_COUNT);
    expect([...ranks].sort((a, b) => a - b)).toEqual(
      Array.from({ length: PANEL_COUNT }, (_, i) => i),
    );
    expect(litRanks(seed, PANEL_COUNT)).toEqual(ranks);
    expect(litRanks(seed + 1, PANEL_COUNT)).not.toEqual(ranks);
    // Os primeiros 10% não estão todos numa faixa do painel.
    const first = Array.from(ranks.entries()).filter(([, rank]) => rank < PANEL_COUNT / 10);
    expect(new Set(first.map(([led]) => Math.floor(led / 48 / 6))).size).toBe(8);
  });
});
