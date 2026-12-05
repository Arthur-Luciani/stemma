import { act, render } from '@testing-library/react';

import { setReducedMotion } from '../test/media';
import { LedWave } from './LedWave';
import { PALETTE_TOKENS, rgbString, stemShade, type LedPalette } from './waveGrid';

const PALETTE: LedPalette = {
  back: [13, 12, 10],
  off: [34, 32, 27],
  lit: [236, 226, 204],
  white: [255, 250, 238],
  stems: {
    vocals: [108, 184, 240],
    drums: [224, 122, 79],
    bass: [63, 184, 150],
    other: [201, 139, 208],
  },
};
const OFF = rgbString(PALETTE.off);
const VOCALS = (gain: number) => rgbString(stemShade('vocals', gain, PALETTE));

/** Tamanho que o jsdom não tem: 100×60 px de CSS → 13 colunas × 7 linhas de LED de 6 px. */
const COLS = 13;
const ROWS = 7;

const tokens: Record<string, string> = {
  [PALETTE_TOKENS.back]: '#0d0c0a',
  [PALETTE_TOKENS.off]: '#22201b',
  [PALETTE_TOKENS.lit]: '#ece2cc',
  [PALETTE_TOKENS.white]: '#fffaee',
  [PALETTE_TOKENS.vocals]: '#6cb8f0',
  [PALETTE_TOKENS.drums]: '#e07a4f',
  [PALETTE_TOKENS.bass]: '#3fb896',
  [PALETTE_TOKENS.other]: '#c98bd0',
};

let rect = { width: 100, height: 60 };

/** Canvas falso: cada fundo desenhado abre um quadro; os LEDs seguintes vão para ele. */
function fakeCanvas() {
  const frames: string[][] = [];
  const context = {
    fillStyle: '',
    fillRect(_x: number, _y: number, w: number) {
      if (w > 20) frames.push([]);
      else frames[frames.length - 1]?.push(this.fillStyle);
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(
    () =>
      ({ ...rect, x: 0, y: 0, top: 0, left: 0, right: rect.width, bottom: rect.height }) as DOMRect,
  );
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    () => ({ getPropertyValue: (name: string) => tokens[name] ?? '' }) as CSSStyleDeclaration,
  );
  return {
    frames,
    last: () => frames[frames.length - 1] ?? [],
    /** Cores diferentes do apagado no último quadro. */
    colors: () => new Set(frames[frames.length - 1]?.filter((c) => c !== OFF)),
    count: (color: string) => frames[frames.length - 1]?.filter((c) => c === color).length ?? 0,
  };
}

/** `requestAnimationFrame` manual: cada `tick(ms)` avança o relógio e roda os quadros. */
function fakeFrames() {
  let now = 0;
  let queue: FrameRequestCallback[] = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queue.push(cb);
    return queue.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    queue = [];
  });
  return {
    pending: () => queue.length,
    tick(ms: number) {
      now += ms;
      const run = queue;
      queue = [];
      act(() => {
        run.forEach((cb) => {
          cb(now);
        });
      });
    },
  };
}

/** `ResizeObserver` falso: guarda o aviso para o teste disparar. */
function fakeObserver() {
  const callbacks: (() => void)[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        callbacks.push(cb);
      }
      observe() {}
      disconnect() {}
    },
  );
  return {
    resize(width: number, height: number) {
      rect = { width, height };
      act(() => {
        callbacks.forEach((cb) => {
          cb();
        });
      });
    },
  };
}

const PEAKS = {
  vocals: Array.from({ length: 64 }, () => 1),
  drums: Array.from({ length: 64 }, () => 0.5),
};

beforeEach(() => {
  rect = { width: 100, height: 60 };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setReducedMotion(false);
});

describe('LedWave', () => {
  it('desenha uma vez ao montar: o fundo e todos os LEDs da grade', () => {
    const canvas = fakeCanvas();
    render(<LedWave mode="stack" peaks={PEAKS} />);
    expect(canvas.frames).toHaveLength(1);
    expect(canvas.last()).toHaveLength(COLS * ROWS);
  });

  it('modo pilha: colunas cheias (voz embaixo, bateria em cima); sem peaks, só LED apagado', () => {
    const canvas = fakeCanvas();
    const { rerender } = render(<LedWave mode="stack" peaks={PEAKS} />);
    expect(canvas.colors()).toEqual(new Set([VOCALS(1), rgbString(PALETTE.stems.drums)]));
    rerender(<LedWave mode="stack" peaks={null} />);
    expect(canvas.colors().size).toBe(0);
    expect(canvas.count(OFF)).toBe(COLS * ROWS);
  });

  it('modo faixa: só o stem, na cor dele', () => {
    const canvas = fakeCanvas();
    render(<LedWave mode="lane" stem="drums" peaks={PEAKS} />);
    expect(canvas.colors()).toEqual(new Set([rgbString(PALETTE.stems.drums)]));
  });

  it('só redesenha quando as props mudam: objetos novos com os mesmos valores não contam', () => {
    const canvas = fakeCanvas();
    const frames = fakeFrames();
    const { rerender } = render(
      <LedWave
        mode="stack"
        peaks={PEAKS}
        brightness={{ vocals: 1 }}
        loop={{ a: 1, b: 2 }}
        duration={10}
      />,
    );
    expect(canvas.frames).toHaveLength(1);
    rerender(
      <LedWave
        mode="stack"
        peaks={PEAKS}
        brightness={{ vocals: 1 }}
        loop={{ a: 1, b: 2 }}
        duration={10}
      />,
    );
    rerender(
      <LedWave
        mode="stack"
        peaks={PEAKS}
        brightness={{ vocals: 1, drums: 1, bass: 1, other: 1 }}
        loop={{ a: 1, b: 2 }}
        duration={10}
      />,
    );
    frames.tick(500);
    expect(canvas.frames).toHaveLength(1);
    expect(frames.pending()).toBe(0);
  });

  it('redesenha quando mudam os peaks, o loop ou as linhas', () => {
    const canvas = fakeCanvas();
    const { rerender } = render(<LedWave mode="stack" peaks={PEAKS} duration={10} />);
    rerender(<LedWave mode="stack" peaks={{ vocals: [0.2, 0.2] }} duration={10} />);
    expect(canvas.frames).toHaveLength(2);
    rerender(
      <LedWave mode="stack" peaks={{ vocals: [0.2, 0.2] }} duration={10} loop={{ a: 2, b: 5 }} />,
    );
    expect(canvas.frames).toHaveLength(3);
    rerender(
      <LedWave
        mode="stack"
        peaks={{ vocals: [0.2, 0.2] }}
        duration={10}
        loop={{ a: 2, b: 5 }}
        rows={4}
      />,
    );
    expect(canvas.frames).toHaveLength(4);
    expect(canvas.last()).toHaveLength(COLS * 4);
  });

  it('redesenha quando o tamanho muda, e só então', () => {
    const canvas = fakeCanvas();
    const observer = fakeObserver();
    render(<LedWave mode="stack" peaks={PEAKS} />);
    observer.resize(100, 60); // o primeiro aviso do observador é o tamanho de agora
    expect(canvas.frames).toHaveLength(1);
    observer.resize(200, 60);
    expect(canvas.frames).toHaveLength(2);
    expect(canvas.last()).toHaveLength(Math.floor(193 / 7) * ROWS);
  });

  it('redesenha quando só o DPR muda (zoom do navegador), com o mesmo tamanho em CSS', () => {
    const canvas = fakeCanvas();
    const observer = fakeObserver();
    vi.stubGlobal('devicePixelRatio', 2);
    render(<LedWave mode="stack" peaks={PEAKS} />);
    observer.resize(100, 60);
    expect(canvas.frames).toHaveLength(1);
    vi.stubGlobal('devicePixelRatio', 3);
    observer.resize(100, 60);
    expect(canvas.frames).toHaveLength(2);
  });

  it('com loop, só as colunas do trecho ficam acesas; o resto apaga até o fantasma', () => {
    const canvas = fakeCanvas();
    render(<LedWave mode="lane" stem="vocals" peaks={PEAKS} loop={{ a: 0, b: 5 }} duration={10} />);
    // Metade das colunas (pelo centro) acesas, a outra metade no fantasma; a forma não muda.
    const half = Math.round(COLS / 2) * ROWS;
    expect(canvas.count(VOCALS(1))).toBe(half);
    expect(canvas.count(VOCALS(0))).toBe(COLS * ROWS - half);
  });

  it('sem loop, tudo aceso', () => {
    const canvas = fakeCanvas();
    render(<LedWave mode="lane" stem="vocals" peaks={PEAKS} duration={10} />);
    expect(canvas.colors()).toEqual(new Set([VOCALS(1)]));
  });

  it('ligar o loop apaga o resto com a mesma transição do brilho', () => {
    const canvas = fakeCanvas();
    const frames = fakeFrames();
    const { rerender } = render(<LedWave mode="lane" stem="vocals" peaks={PEAKS} duration={10} />);
    rerender(
      <LedWave mode="lane" stem="vocals" peaks={PEAKS} duration={10} loop={{ a: 0, b: 5 }} />,
    );
    expect(canvas.colors()).toEqual(new Set([VOCALS(1)]));
    frames.tick(75);
    expect(canvas.colors().size).toBe(2);
    frames.tick(75);
    expect(canvas.colors()).toEqual(new Set([VOCALS(1), VOCALS(0)]));
    expect(frames.pending()).toBe(0);
  });

  it('rascunho: o aceso vai do começo até o cursor, e acompanha o cursor', () => {
    const canvas = fakeCanvas();
    const frames = fakeFrames();
    let cursor = 0;
    render(
      <LedWave
        mode="lane"
        stem="vocals"
        peaks={PEAKS}
        duration={10}
        loop={{ a: 0, b: 0 }}
        litTo={() => cursor}
      />,
    );
    expect(canvas.count(VOCALS(1))).toBe(0);
    const drawn = canvas.frames.length;
    frames.tick(16);
    expect(canvas.frames).toHaveLength(drawn);
    cursor = 5;
    frames.tick(16);
    expect(canvas.count(VOCALS(1))).toBe(Math.round(COLS / 2) * ROWS);
  });

  it('janela: desenha só o pedaço da música (a mini onda do trecho)', () => {
    const canvas = fakeCanvas();
    const peaks = {
      vocals: [...Array.from({ length: 32 }, () => 1), ...Array.from({ length: 32 }, () => 0)],
    };
    render(
      <LedWave mode="lane" stem="vocals" peaks={peaks} duration={10} window={{ a: 5, b: 10 }} />,
    );
    expect(canvas.colors().size).toBe(0);
  });

  describe('transição de brilho', () => {
    it('leva ~150 ms: passa por valores intermediários e para ao chegar', () => {
      const canvas = fakeCanvas();
      const frames = fakeFrames();
      const { rerender } = render(<LedWave mode="lane" stem="vocals" peaks={PEAKS} />);
      expect(canvas.colors()).toEqual(new Set([VOCALS(1)]));

      rerender(<LedWave mode="lane" stem="vocals" peaks={PEAKS} brightness={{ vocals: 0 }} />);
      // O quadro de partida ainda é o brilho de antes; nada mudou de uma vez.
      expect(canvas.colors()).toEqual(new Set([VOCALS(1)]));
      expect(frames.pending()).toBe(1);

      frames.tick(75);
      const middle = [...canvas.colors()][0];
      expect(canvas.colors().size).toBe(1);
      expect(middle).not.toBe(VOCALS(1));
      expect(middle).not.toBe(VOCALS(0));
      expect(frames.pending()).toBe(1);

      frames.tick(75);
      expect(canvas.colors()).toEqual(new Set([VOCALS(0)]));
      expect(frames.pending()).toBe(0);
      const drawn = canvas.frames.length;
      frames.tick(1000);
      expect(canvas.frames).toHaveLength(drawn);
    });

    it('acima de 100% clareia, e a forma é a mesma antes e depois', () => {
      const canvas = fakeCanvas();
      const frames = fakeFrames();
      const { rerender } = render(<LedWave mode="lane" stem="vocals" peaks={PEAKS} />);
      const lit = canvas.last().filter((c) => c !== OFF).length;
      rerender(<LedWave mode="lane" stem="vocals" peaks={PEAKS} brightness={{ vocals: 1.5 }} />);
      frames.tick(200);
      expect(canvas.colors()).toEqual(new Set([VOCALS(1.5)]));
      expect(canvas.last().filter((c) => c !== OFF)).toHaveLength(lit);
    });

    it('abrir já com um brilho não anima do zero', () => {
      const canvas = fakeCanvas();
      const frames = fakeFrames();
      render(<LedWave mode="lane" stem="vocals" peaks={PEAKS} brightness={{ vocals: 0 }} />);
      expect(frames.pending()).toBe(0);
      expect(canvas.colors()).toEqual(new Set([VOCALS(0)]));
    });

    it('com "reduzir movimento", a troca é direta, sem quadros', () => {
      setReducedMotion(true);
      const canvas = fakeCanvas();
      const frames = fakeFrames();
      const { rerender } = render(<LedWave mode="lane" stem="vocals" peaks={PEAKS} />);
      rerender(<LedWave mode="lane" stem="vocals" peaks={PEAKS} brightness={{ vocals: 0 }} />);
      expect(frames.pending()).toBe(0);
      expect(canvas.frames).toHaveLength(2);
      expect(canvas.colors()).toEqual(new Set([VOCALS(0)]));
    });
  });

  it('decorativa sem rótulo; com rótulo, vira imagem para o leitor de tela', () => {
    fakeCanvas();
    const { container, rerender } = render(<LedWave mode="stack" peaks={PEAKS} />);
    const root = container.firstElementChild;
    expect(root).toHaveAttribute('aria-hidden', 'true');
    expect(root).not.toHaveAttribute('role');
    rerender(<LedWave mode="stack" peaks={PEAKS} label="Forma de onda da música" />);
    expect(root).toHaveAttribute('role', 'img');
    expect(root).toHaveAttribute('aria-label', 'Forma de onda da música');
    expect(root).not.toHaveAttribute('aria-hidden');
  });

  it('com linhas fixas, a altura é a do painel', () => {
    fakeCanvas();
    const { container } = render(<LedWave mode="stack" peaks={PEAKS} rows={8} cell={6} />);
    expect((container.firstElementChild as HTMLElement).style.height).toBe(
      `${String(8 * 7 - 1 + 8)}px`,
    );
  });
});
