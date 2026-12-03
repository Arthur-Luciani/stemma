import { act, render } from '@testing-library/react';

import { coverProps } from '../lib/session';
import { setReducedMotion } from '../test/media';
import { solidCover } from '../test/fixtures';
import { LedCover, LedFrame, LIGHT_UP_MS } from './LedCover';
import type { Session } from '../api/types';
import { LED_OFF, LED_RED, ledColor } from './ledGrid';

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

describe('coverProps (o ícone pequeno, ADR 0021/0026)', () => {
  const none = { lit: null, signal: null, defect: false };
  const props = (state: Session['state'], progress = 40, error_code: string | null = null) =>
    coverProps({ state, progress, error_code });

  it('cor só quando pronta; acende só separando', () => {
    expect(props('ready', 100)).toEqual({ ...none, mode: 'color' });
    expect(props('separating', 62)).toEqual({ ...none, mode: 'gray', lit: 0.62 });
  });

  it('baixando: o sinal subindo com o progresso', () => {
    expect(props('downloading', 55)).toEqual({ ...none, mode: 'gray', signal: 0.55 });
  });

  it('fila e rascunho: parados, sem sequenciador', () => {
    for (const state of ['draft', 'queued'] as const)
      expect(props(state)).toEqual({ ...none, mode: 'gray' });
  });

  it('falhou: cinza com o LED vermelho; cancelada: sem vermelho', () => {
    expect(props('failed', 40, 'gpu_oom')).toEqual({ ...none, mode: 'gray', defect: true });
    expect(props('failed', 0, 'cancelled')).toEqual({ ...none, mode: 'gray' });
  });
});

describe('LedCover: o ícone pequeno', () => {
  it('baixando: as linhas de baixo com o sinal, o resto apagado', () => {
    const cells = new Map<number, string>();
    const context = {
      fillStyle: '',
      fillRect(x: number, y: number) {
        cells.set(y * 16 + x, this.fillStyle);
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => context as unknown as CanvasRenderingContext2D,
    );
    setReducedMotion(true);
    const { container } = render(<LedCover cover={null} size={44} mode="gray" signal={0.25} />);
    expect(container.querySelector('[data-signal]')).toHaveAttribute('data-signal', '4');
    const off = `rgb(${LED_OFF.join(',')})`;
    expect(cells.get(15 * 16)).not.toBe(off);
    expect(cells.get(12 * 16)).not.toBe(off);
    expect(cells.get(11 * 16)).toBe(off);
    setReducedMotion(false);
  });

  it('falhou: um LED vermelho, sem animação', () => {
    const cells = new Map<number, string>();
    const context = {
      fillStyle: '',
      fillRect(x: number, y: number) {
        cells.set(y * 16 + x, this.fillStyle);
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => context as unknown as CanvasRenderingContext2D,
    );
    const raf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    render(<LedCover cover={COVER} size={44} mode="gray" defect />);
    const red = `rgb(${LED_RED.join(',')})`;
    expect([...cells.values()].filter((c) => c === red)).toHaveLength(1);
    expect(raf).not.toHaveBeenCalled();
  });
});

describe('LedFrame: a grade (#146)', () => {
  it('o ícone segue 16×16, sem variável de grade; a capa grande é 48×48', () => {
    const icon = render(<LedFrame canvasRef={null} />);
    const small = icon.container.querySelector<HTMLElement>('[data-led]');
    expect(small?.querySelector('canvas')).toHaveAttribute('width', '16');
    expect(small?.querySelector('canvas')).toHaveAttribute('height', '16');
    expect(small?.style.getPropertyValue('--led-cells')).toBe('');
    icon.unmount();

    const big = render(<LedFrame canvasRef={null} large grid={48} />);
    const panel = big.container.querySelector<HTMLElement>('[data-led]');
    expect(panel?.querySelector('canvas')).toHaveAttribute('width', '48');
    expect(panel?.querySelector('canvas')).toHaveAttribute('height', '48');
    expect(panel?.style.getPropertyValue('--led-cells')).toBe('48');
  });

  it('o LedCover (a Biblioteca, a barrinha, a fila e o mixer) continua desenhando 16×16', () => {
    const { container } = render(<LedCover cover={COVER} mode="color" />);
    expect(container.querySelector('canvas')).toHaveAttribute('width', '16');
    expect(container.querySelector('[data-led]')?.getAttribute('style') ?? '').not.toContain(
      '--led-cells',
    );
  });
});
