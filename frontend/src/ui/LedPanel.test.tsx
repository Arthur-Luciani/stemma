import { render } from '@testing-library/react';

import { solidCover } from '../test/fixtures';
import { decodePanel, panelColors } from './ledCover';
import { LedPanel } from './LedPanel';

const panel = (cols: number, rows: number, byte = 200) => ({
  cols,
  rows,
  rgb: btoa(String.fromCharCode(...new Array<number>(cols * rows * 3).fill(byte))),
});

describe('LedPanel', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('48×48 e 60×34 na proporção da capa', () => {
    const { container, rerender } = render(<LedPanel panel={panel(48, 48)} cover={null} />);
    const span = container.firstElementChild as HTMLElement;
    expect(span).toHaveAttribute('data-cols', '48');
    expect(span.querySelector('canvas')).toHaveAttribute('width', String(48 * 8));
    rerender(<LedPanel panel={panel(60, 34)} cover={null} />);
    expect(span).toHaveAttribute('data-rows', '34');
    expect(span.style.aspectRatio).toBe('60 / 34');
  });

  it('sem o painel, o ícone 16×16 ampliado', () => {
    const { container } = render(<LedPanel panel={null} cover={solidCover(1, 2, 3)} />);
    expect(container.firstElementChild).toHaveAttribute('data-cols', '16');
  });
});

describe('painel grande', () => {
  it('rejeita painel malformado', () => {
    expect(decodePanel({ cols: 48, rows: 48, rgb: btoa('abc') })).toBeNull();
    expect(decodePanel(null)).toBeNull();
  });

  it('o quase preto vira LED apagado, mais cedo que no ícone', () => {
    const grid = decodePanel(panel(2, 1, 20));
    expect(grid && panelColors(grid)).toEqual(['rgb(34,32,27)', 'rgb(34,32,27)']);
  });
});
