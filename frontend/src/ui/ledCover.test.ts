import {
  LED_COUNT,
  LED_OFF,
  coverSeed,
  decodeCover,
  glowAmount,
  ledColor,
  ledColors,
  ledGray,
  litCount,
  litRanks,
} from './ledCover';
import { solidCover } from '../test/fixtures';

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
