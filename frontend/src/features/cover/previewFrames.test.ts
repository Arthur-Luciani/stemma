import { describe, expect, it } from 'vitest';

import { solidCover } from '../../test/fixtures';
import { PANEL_COUNT, PANEL_GRID } from '../../ui/ledGrid';
import { DEFAULT_PALETTE, type Frame } from '../../ui/panelFrames';
import { DEFAULT_STEMS, SEARCH_DIM, coverFrame, rollFrame, searchFrame } from './previewFrames';

const palette = DEFAULT_PALETTE;
const solid = (rgb: readonly [number, number, number]): Frame =>
  Array.from({ length: PANEL_COUNT }, () => rgb);

describe('coverFrame', () => {
  it('amplia o ícone 16×16 para 48×48 quando não há painel', () => {
    const frame = coverFrame(null, solidCover(200, 40, 40));
    expect(frame).toHaveLength(PANEL_COUNT);
    expect(frame?.[0]).toEqual(frame?.[PANEL_COUNT - 1]);
  });

  it('prefere o painel do servidor', () => {
    const rgb = btoa(
      String.fromCharCode(...Array.from({ length: PANEL_COUNT }, () => [40, 80, 220]).flat()),
    );
    const frame = coverFrame({ cols: 48, rows: 48, rgb }, solidCover(200, 40, 40));
    const [r, , b] = frame?.[0] ?? [0, 0, 0];
    expect(b).toBeGreaterThan(r);
  });

  it('sem nada, null', () => {
    expect(coverFrame(null, null)).toBeNull();
  });
});

describe('searchFrame', () => {
  it('apaga a capa e clareia a linha que varre', () => {
    const base = solid([200, 100, 50]);
    const frame = searchFrame(base, 0, palette);
    // tique 0: a linha está no 1º bloco (as 3 primeiras linhas de LED).
    const top = frame[0] ?? [0, 0, 0];
    const bottom = frame[PANEL_COUNT - 1] ?? [0, 0, 0];
    expect(top[0]).toBeGreaterThan(bottom[0]);
    expect(bottom[0]).toBeCloseTo(200 + (palette.off[0] - 200) * SEARCH_DIM);
  });

  it('a linha desce com o tempo', () => {
    const base = solid([200, 100, 50]);
    const row = (tick: number) => {
      const frame = searchFrame(base, tick, palette);
      let best = 0;
      for (let y = 1; y < PANEL_GRID; y++)
        if ((frame[y * PANEL_GRID]?.[1] ?? 0) > (frame[best * PANEL_GRID]?.[1] ?? 0)) best = y;
      return best;
    };
    expect(row(15)).toBeGreaterThan(row(0));
  });
});

describe('rollFrame', () => {
  it('é determinístico no tique e muda de um tique para o outro', () => {
    const a = rollFrame(3, DEFAULT_STEMS, palette);
    expect(rollFrame(3.4, DEFAULT_STEMS, palette)).toEqual(a);
    expect(rollFrame(4, DEFAULT_STEMS, palette)).not.toEqual(a);
  });

  it('pinta em blocos de 3×3, com LEDs apagados e acesos', () => {
    const frame = rollFrame(7, DEFAULT_STEMS, palette);
    expect(frame[1]).toEqual(frame[0]);
    expect(frame[PANEL_GRID + 2]).toEqual(frame[0]);
    expect(frame.some((c) => c === palette.off)).toBe(true);
    expect(frame.some((c) => c !== palette.off)).toBe(true);
  });
});
