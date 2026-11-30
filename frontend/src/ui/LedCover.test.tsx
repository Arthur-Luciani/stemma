import { act, render } from '@testing-library/react';

import { coverProps } from '../lib/session';
import { setReducedMotion } from '../test/media';
import { solidCover } from '../test/fixtures';
import { LedCover, LIGHT_UP_MS } from './LedCover';
import { ledColor } from './ledCover';

const COVER = solidCover(200, 30, 40);
const COLOR = `rgb(${ledColor(200, 30, 40).map(Math.round).join(',')})`;

/** Canvas falso: guarda a cor de cada LED do último quadro desenhado. */
function fakeCanvas() {
  const cells = new Map<number, string>();
  let draws = 0;
  const context = {
    fillStyle: '',
    fillRect(x: number, y: number) {
      cells.set(y * 16 + x, this.fillStyle);
      if (x === 15 && y === 15) draws++;
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => context as unknown as CanvasRenderingContext2D,
  );
  return {
    lit: () => [...cells.values()].filter((c) => c === COLOR).length,
    draws: () => draws,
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

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('LedCover', () => {
  it('sem capa, mostra o ícone do app (sem canvas)', () => {
    const { container } = render(<LedCover cover={null} size={44} mode="color" />);
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelectorAll('rect')).toHaveLength(4);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('pronta: desenha tudo em cor', () => {
    const canvas = fakeCanvas();
    render(<LedCover cover={COVER} size={44} mode="color" />);
    expect(canvas.lit()).toBe(256);
  });

  it('cinza: nenhum LED em cor', () => {
    const canvas = fakeCanvas();
    render(<LedCover cover={COVER} size={44} mode="gray" />);
    expect(canvas.draws()).toBe(1);
    expect(canvas.lit()).toBe(0);
  });

  it('abre já no progresso atual, sem animar do zero', () => {
    const canvas = fakeCanvas();
    const frames = fakeFrames();
    render(<LedCover cover={COVER} size={44} mode="gray" lit={0.5} />);
    expect(frames.pending()).toBe(0);
    // Com brilho, os últimos 4% acesos não estão na cor pura.
    expect(canvas.lit()).toBeGreaterThan(110);
    expect(canvas.lit()).toBeLessThanOrEqual(128);
  });

  it('o progresso sobe e os LEDs acendem aos poucos até o novo valor', () => {
    const canvas = fakeCanvas();
    const frames = fakeFrames();
    const { rerender } = render(<LedCover cover={COVER} size={44} mode="gray" lit={0} />);
    expect(canvas.lit()).toBe(0);

    rerender(<LedCover cover={COVER} size={44} mode="gray" lit={0.5} />);
    frames.tick(LIGHT_UP_MS / 2);
    const halfway = canvas.lit();
    expect(halfway).toBeGreaterThan(0);
    expect(halfway).toBeLessThan(110);

    frames.tick(LIGHT_UP_MS);
    expect(canvas.lit()).toBeGreaterThan(halfway);
    expect(frames.pending()).toBe(0); // parou: nada roda a 60 fps parado
  });

  it('com menos movimento, troca direta e sem brilho', () => {
    setReducedMotion(true);
    const canvas = fakeCanvas();
    const frames = fakeFrames();
    const { rerender } = render(<LedCover cover={COVER} size={44} mode="gray" lit={0} />);

    rerender(<LedCover cover={COVER} size={44} mode="gray" lit={0.5} />);

    expect(frames.pending()).toBe(0);
    expect(canvas.lit()).toBe(128);
  });

  it('não redesenha se nada mudou', () => {
    const canvas = fakeCanvas();
    const { rerender } = render(<LedCover cover={COVER} size={44} mode="color" />);
    rerender(<LedCover cover={COVER} size={44} mode="color" />);
    expect(canvas.draws()).toBe(1);
  });
});

describe('coverProps', () => {
  it('cor só quando pronta; acende só separando', () => {
    expect(coverProps({ state: 'ready', progress: 100 })).toEqual({ mode: 'color', lit: null });
    expect(coverProps({ state: 'separating', progress: 62 })).toEqual({ mode: 'gray', lit: 0.62 });
    for (const state of ['draft', 'queued', 'downloading', 'failed'] as const)
      expect(coverProps({ state, progress: 40 })).toEqual({ mode: 'gray', lit: null });
  });
});
