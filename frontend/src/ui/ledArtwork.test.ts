import { panelOf, solidCover, solidPanel } from '../test/fixtures';
import {
  ARTWORK_BORDER,
  ARTWORK_CELL,
  ARTWORK_SIZE,
  artworkGrid,
  paintArtwork,
  renderArtwork,
} from './ledArtwork';
import { ledColor, PANEL_LED, type LedGrid } from './ledGrid';

/** O ícone 16×16 de uma cor em blocos (sempre existe). */
function iconGrid(r: number, g: number, b: number): LedGrid {
  const grid = artworkGrid(null, solidCover(r, g, b));
  if (!grid) throw new Error('sem grade');
  return grid;
}

const colors = { ink: 'ink', back: 'back', grid: 'grid' };

/** Contexto falso que grava cada retângulo com a cor da vez. */
function recorder() {
  const rects: { color: string; x: number; y: number; w: number; h: number }[] = [];
  const context = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ color: context.fillStyle, x, y, w, h });
    },
  };
  return { context, rects };
}

describe('artworkGrid', () => {
  it('sem capa, nada (fica o ícone do app)', () => {
    expect(artworkGrid(solidPanel(1, 2, 3), null)).toBeNull();
  });

  it('o painel 48×48 passa direto', () => {
    const grid = artworkGrid(
      panelOf((x) => [x, 0, 0]),
      solidCover(9, 9, 9),
    );
    expect(grid).toMatchObject({ cols: 48, rows: 48 });
    expect(grid?.pixels[47 * 3]).toBe(47);
  });

  it('o painel largo vira o quadrado de 48×48', () => {
    expect(artworkGrid(solidPanel(200, 60, 40, 60, 34), solidCover(1, 1, 1))).toMatchObject({
      cols: 48,
      rows: 48,
    });
  });

  it('sem painel, o ícone 16×16 em blocos de 3×3', () => {
    const grid = artworkGrid(null, solidCover(200, 60, 40));
    expect(grid).toMatchObject({ cols: 48, rows: 48 });
    expect(Array.from(grid?.pixels.slice(0, 3) ?? [])).toEqual([200, 60, 40]);
  });
});

describe('paintArtwork', () => {
  it('moldura de tinta, LEDs em cor do painel e a trama por cima', () => {
    const { context, rects } = recorder();
    const grid = artworkGrid(solidPanel(200, 60, 40), solidCover(1, 1, 1));
    if (!grid) throw new Error('sem grade');
    paintArtwork(context, grid, colors);

    expect(rects[0]).toEqual({ color: 'ink', x: 0, y: 0, w: ARTWORK_SIZE, h: ARTWORK_SIZE });
    expect(rects[1]).toMatchObject({ color: 'back', x: ARTWORK_BORDER, w: 48 * ARTWORK_CELL });

    const [r, g, b] = ledColor(200, 60, 40, PANEL_LED);
    const leds = rects.filter(
      (rect) => rect.color === `rgb(${String(r)},${String(g)},${String(b)})`,
    );
    expect(leds).toHaveLength(48 * 48);
    expect(leds[49]).toMatchObject({
      x: ARTWORK_BORDER + ARTWORK_CELL,
      y: ARTWORK_BORDER + ARTWORK_CELL,
      w: ARTWORK_CELL,
    });

    const lines = rects.filter((rect) => rect.color === 'grid');
    expect(lines).toHaveLength(96);
    // A trama vem depois do último LED (por cima).
    const firstLine = rects.findIndex((rect) => rect.color === 'grid');
    expect(firstLine).toBe(2 + 48 * 48);
  });

  it('a imagem tem 512px: 48 LEDs de 10 e a moldura', () => {
    expect(ARTWORK_SIZE).toBe(512);
  });
});

describe('renderArtwork', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sem canvas (jsdom), null', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(renderArtwork(iconGrid(1, 2, 3))).toBeNull();
  });

  it('com canvas, um PNG com as cores dos tokens', () => {
    const { context, rects } = recorder();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,x');
    document.documentElement.style.setProperty('--ink', ' #14130f');
    expect(renderArtwork(iconGrid(1, 2, 3))).toBe('data:image/png;base64,x');
    expect(rects[0]?.color).toBe('#14130f');
    document.documentElement.style.removeProperty('--ink');
  });
});
