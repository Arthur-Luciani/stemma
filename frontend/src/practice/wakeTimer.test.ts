import { PageTimer, WorkerTimer } from './wakeTimer';

/** Um Worker falso com o mesmo combinado do `wake.worker.ts`. */
class FakeWorker {
  onmessage: ((e: MessageEvent<number>) => void) | null = null;
  readonly asked: { id: number; ms: number }[] = [];
  postMessage(m: { id: number; ms: number }): void {
    this.asked.push(m);
  }
  fire(id: number): void {
    this.onmessage?.({ data: id } as MessageEvent<number>);
  }
}

describe('o despertador da tentativa (#333)', () => {
  it('no Worker, só o último alarme pedido acorda, e uma vez', () => {
    const worker = new FakeWorker();
    const timer = new WorkerTimer(worker as unknown as Worker);
    const first = vi.fn();
    const second = vi.fn();
    timer.wake(20, first);
    timer.wake(5, second);
    expect(worker.asked.map((m) => m.ms)).toEqual([20, 5]);
    const [a, b] = worker.asked.map((m) => m.id);
    // O aviso do primeiro já estava a caminho quando o segundo foi pedido.
    worker.fire(a ?? 0);
    expect(first).not.toHaveBeenCalled();
    worker.fire(b ?? 0);
    worker.fire(b ?? 0);
    expect(second).toHaveBeenCalledTimes(1);

    timer.wake(5, first);
    timer.cancel();
    worker.fire(worker.asked.at(-1)?.id ?? 0);
    expect(first).not.toHaveBeenCalled();
  });

  it('na página, o mesmo', () => {
    vi.useFakeTimers();
    try {
      const timer = new PageTimer();
      const first = vi.fn();
      const second = vi.fn();
      timer.wake(20, first);
      timer.wake(5, second);
      vi.advanceTimersByTime(50);
      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledTimes(1);
      timer.wake(5, first);
      timer.cancel();
      vi.advanceTimersByTime(50);
      expect(first).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
