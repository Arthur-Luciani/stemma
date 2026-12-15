import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  HOLD_DELAY_MS,
  HOLD_TICK_MS,
  holdStep,
  useHoldRepeat,
  type HoldOptions,
} from './holdRepeat';

function Steps({
  onStep,
  options,
}: {
  onStep: (delta: number, held: boolean) => boolean;
  options?: HoldOptions;
}) {
  const { holding, handlers } = useHoldRepeat(onStep, options);
  return (
    <>
      <button type="button" {...handlers(-1)}>
        menos
      </button>
      <button type="button" {...handlers(1)}>
        {holding === 1 ? 'segurando' : 'mais'}
      </button>
    </>
  );
}

describe('−0,1/+0,1 que aceleram ao segurar', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('o passo cresce com o tempo segurado: 0,1 → 0,5 → 1 → 2 s', () => {
    expect(holdStep(0)).toBe(0.1);
    expect(holdStep(1300)).toBe(0.1);
    expect(holdStep(1301)).toBe(0.5);
    expect(holdStep(2601)).toBe(1);
    expect(holdStep(4001)).toBe(2);
  });

  it('um toque é um passo só (o click depois do toque não conta de novo)', () => {
    const onStep = vi.fn<(delta: number, held: boolean) => boolean>(() => true);
    render(<Steps onStep={onStep} />);
    const plus = screen.getByRole('button', { name: 'mais' });
    fireEvent.pointerDown(plus, { button: 0 });
    fireEvent.pointerUp(plus);
    fireEvent.click(plus);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(onStep).toHaveBeenLastCalledWith(0.1, false);
  });

  it('pelo teclado (click sem toque), cada acionamento é um passo', () => {
    const onStep = vi.fn<(delta: number, held: boolean) => boolean>(() => true);
    render(<Steps onStep={onStep} />);
    fireEvent.click(screen.getByRole('button', { name: 'menos' }));
    fireEvent.click(screen.getByRole('button', { name: 'menos' }));
    expect(onStep).toHaveBeenCalledTimes(2);
    expect(onStep).toHaveBeenLastCalledWith(-0.1, false);
  });

  it('segurar repete depois de 0,4 s e acelera; soltar para', () => {
    vi.useFakeTimers();
    const onStep = vi.fn<(delta: number, held: boolean) => boolean>(() => true);
    render(<Steps onStep={onStep} />);
    const plus = screen.getByRole('button', { name: 'mais' });
    fireEvent.pointerDown(plus, { button: 0 });
    expect(screen.getByRole('button', { name: 'segurando' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_TICK_MS);
    });
    expect(onStep.mock.calls.length).toBeGreaterThanOrEqual(3);
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(onStep).toHaveBeenLastCalledWith(2, true);
    fireEvent.pointerUp(plus);
    const calls = onStep.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onStep).toHaveBeenCalledTimes(calls);
    expect(screen.getByRole('button', { name: 'mais' })).toBeInTheDocument();
  });

  it('para de repetir no começo ou no fim da música', () => {
    vi.useFakeTimers();
    const onStep = vi.fn<(delta: number, held: boolean) => boolean>(() => false);
    render(<Steps onStep={onStep} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'menos' }), { button: 0 });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onStep).toHaveBeenCalledTimes(1);
  });

  it('opções próprias: o 1º passo, o tamanho e o ritmo da repetição (a velocidade do Treino)', () => {
    vi.useFakeTimers();
    const onStep = vi.fn<(delta: number, held: boolean) => boolean>(() => true);
    const options = {
      first: 1,
      step: (ms: number) => (ms > 1500 ? 5 : 1),
      delayMs: 400,
      tickMs: (ms: number) => (ms > 1500 ? 120 : 70),
    };
    render(<Steps onStep={onStep} options={options} />);
    const plus = screen.getByRole('button', { name: 'mais' });
    fireEvent.pointerDown(plus, { button: 0 });
    expect(onStep).toHaveBeenLastCalledWith(1, false);
    act(() => {
      vi.advanceTimersByTime(470);
    });
    expect(onStep).toHaveBeenLastCalledWith(1, true);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onStep).toHaveBeenLastCalledWith(5, true);
  });
});
