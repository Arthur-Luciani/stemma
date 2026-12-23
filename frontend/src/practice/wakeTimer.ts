/** Um alarme de cada vez: pedir outro troca o anterior. */
export interface WakeTimer {
  /** Chama `cb` daqui a `ms`. */
  wake(ms: number, cb: () => void): void;
  cancel(): void;
}

/** Com os temporizadores da página: nos testes, ou onde não há Worker. */
export class PageTimer implements WakeTimer {
  private timer: ReturnType<typeof setTimeout> | undefined;

  wake(ms: number, cb: () => void): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(cb, ms);
  }

  cancel(): void {
    clearTimeout(this.timer);
  }
}

/**
 * Com os temporizadores de um Worker, como na prova #322. Ele só desperta: que horas são quem diz é
 * o `performance.now()` da página, que é o relógio das batidas (o do Worker começa em outro zero).
 */
export class WorkerTimer implements WakeTimer {
  private readonly worker: Worker;
  private id = 0;
  private cb: (() => void) | null = null;

  constructor(worker: Worker) {
    this.worker = worker;
    worker.onmessage = (e: MessageEvent<number>) => {
      const { cb } = this;
      // Um alarme já trocado pode estar a caminho quando o novo é pedido.
      if (e.data !== this.id || !cb) return;
      this.cb = null;
      cb();
    };
  }

  wake(ms: number, cb: () => void): void {
    this.cb = cb;
    this.worker.postMessage({ id: ++this.id, ms });
  }

  cancel(): void {
    this.cb = null;
  }
}

let shared: WakeTimer | null = null;

/** O despertador do app: um Worker só, criado na primeira tentativa (ela é uma de cada vez). */
export function appTimer(): WakeTimer {
  shared ??=
    typeof Worker === 'undefined'
      ? new PageTimer()
      : new WorkerTimer(
          new Worker(new URL('./wake.worker.ts', import.meta.url), { type: 'module' }),
        );
  return shared;
}
