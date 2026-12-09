/**
 * A capa em LED como imagem (#195): a arte do Media Session (notificação do Android e tela de
 * bloqueio). É a capa grande do acompanhamento (48×48) com o "hardware" da `LedFrame` grande:
 * moldura de tinta, fundo `--led-back` e a trama de `--led-grid-strong` entre os LEDs.
 */
import {
  coverSquare,
  decodeCover,
  decodePanel,
  iconToPanel,
  panelColors,
  PANEL_GRID,
  type LedGrid,
} from './ledGrid';

/** Lado de cada LED na imagem. */
export const ARTWORK_CELL = 10;
/** Largura da moldura de tinta. */
export const ARTWORK_BORDER = 16;
/** Lado da imagem: 48 LEDs de 10px + a moldura = 512px, o maior tamanho que o Android pede. */
export const ARTWORK_SIZE = PANEL_GRID * ARTWORK_CELL + 2 * ARTWORK_BORDER;

/** Cores do "hardware", lidas dos tokens (seguem o tema). */
export interface ArtworkColors {
  ink: string;
  back: string;
  grid: string;
}

/**
 * A grade da arte: o painel do servidor no quadrado de 48×48 (como no acompanhamento); sem painel
 * utilizável, o ícone 16×16 em blocos. Sem capa, `null` (fica o ícone do app).
 */
export function artworkGrid(
  panel: { cols: number; rows: number; rgb: string } | null | undefined,
  cover: string | null,
): LedGrid | null {
  if (cover === null) return null;
  const square = coverSquare(decodePanel(panel));
  if (square) return square;
  const icon = decodeCover(cover);
  return icon ? iconToPanel(icon) : null;
}

type Painter = Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>;

/** Desenha a arte (`ARTWORK_SIZE` de lado) num contexto 2D. */
export function paintArtwork(context: Painter, grid: LedGrid, colors: ArtworkColors): void {
  const inner = grid.cols * ARTWORK_CELL;
  context.fillStyle = colors.ink;
  context.fillRect(0, 0, ARTWORK_SIZE, ARTWORK_SIZE);
  context.fillStyle = colors.back;
  context.fillRect(ARTWORK_BORDER, ARTWORK_BORDER, inner, grid.rows * ARTWORK_CELL);
  panelColors(grid).forEach((color, cell) => {
    context.fillStyle = color;
    const x = ARTWORK_BORDER + (cell % grid.cols) * ARTWORK_CELL;
    const y = ARTWORK_BORDER + Math.floor(cell / grid.cols) * ARTWORK_CELL;
    context.fillRect(x, y, ARTWORK_CELL, ARTWORK_CELL);
  });
  // Trama: uma linha de 1px no começo de cada LED (como o `::after` da `LedFrame` densa).
  context.fillStyle = colors.grid;
  for (let i = 0; i < grid.cols; i++)
    context.fillRect(
      ARTWORK_BORDER + i * ARTWORK_CELL,
      ARTWORK_BORDER,
      1,
      grid.rows * ARTWORK_CELL,
    );
  for (let i = 0; i < grid.rows; i++)
    context.fillRect(ARTWORK_BORDER, ARTWORK_BORDER + i * ARTWORK_CELL, inner, 1);
}

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** A arte em PNG (`data:` URL); `null` sem canvas (jsdom) ou se o navegador recusar. */
export function renderArtwork(grid: LedGrid): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = ARTWORK_SIZE;
  canvas.height = ARTWORK_SIZE;
  const context = canvas.getContext('2d');
  if (!context) return null;
  paintArtwork(context, grid, {
    ink: token('--ink'),
    back: token('--led-back'),
    grid: token('--led-grid-strong'),
  });
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
