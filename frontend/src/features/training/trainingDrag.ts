import {
  createContext,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type PointerEvent,
} from 'react';

/** Quanto o dedo precisa andar para virar arrasto (menos que isso é um toque). */
export const DRAG_SLOP_PX = 6;
/** Abre se a gaveta passou de 38% da altura (ou subiu rápido); fecha se desceu 28% (ou desceu rápido). */
const OPEN_PROGRESS = 0.38;
const CLOSE_PROGRESS = 0.28;
const OPEN_VELOCITY = 0.45;
const CLOSE_VELOCITY = 0.5;
/** A velocidade vale pelos últimos movimentos (ms). */
const VELOCITY_WINDOW_MS = 100;

type Source = 'handle' | 'sheet';
type Phase = 'idle' | 'dragging';
/** Para onde a gaveta vai ao soltar; vale até a URL (`?treino=1`) alcançar a decisão. */
export type Intent = 'open' | 'close' | null;

/**
 * O arrasto da gaveta do Treino (#249): o puxador (fechada) e a alça da gaveta (aberta) falam com
 * o mesmo canal. Nada passa pelo React a cada movimento: a posição vai direto ao elemento
 * (`onMove`); o React só sabe quando o arrasto começa e termina. Fora de qualquer tela é um objeto
 * puro, então os testes o usam sem montar nada.
 */
export class TrainingDrag {
  private handleEl: HTMLElement | null = null;
  private phase: Phase = 'idle';
  private intent: Intent = null;
  private source: Source = 'handle';
  private startTop = 0;
  private viewport = 0;
  private height = 0;
  private dy = 0;
  private samples: { t: number; y: number }[] = [];
  private snapshot = 'idle:';
  private readonly changes = new Set<() => void>();
  private readonly moves = new Set<(offset: number, height: number) => void>();
  private readonly releases = new Set<(offset: number) => void>();

  /** O puxador da tela, para o foco voltar a ele ao fechar a gaveta. */
  get handle(): HTMLElement | null {
    return this.handleEl;
  }

  registerHandle(element: HTMLElement | null): void {
    this.handleEl = element;
  }

  /** A gaveta está sendo arrastada (monta enquanto isso). */
  get dragging(): boolean {
    return this.phase === 'dragging';
  }

  get decided(): Intent {
    return this.intent;
  }

  /** Quanto a gaveta está abaixo da posição aberta (px): 0 aberta, `height` fechada. */
  get offset(): number {
    const raw = this.startTop + this.dy - (this.viewport - this.height);
    return Math.min(Math.max(raw, 0), this.height);
  }

  /** O quanto a gaveta está aberta, de 0 a 1 (o véu usa). */
  get progress(): number {
    return this.height > 0 ? 1 - this.offset / this.height : 0;
  }

  /** A gaveta diz a própria altura (assim que monta ou muda). */
  setHeight(height: number): void {
    this.height = height;
    this.emitMove();
  }

  /**
   * Começa o arrasto. `top` é a borda de cima do que o dedo segura (o puxador, ou a gaveta): a
   * borda de cima da gaveta acompanha a dela.
   */
  begin(source: Source, top: number, y: number, now = performance.now()): void {
    this.source = source;
    this.startTop = top;
    this.viewport = window.innerHeight;
    this.dy = 0;
    this.intent = null;
    this.samples = [{ t: now, y }];
    this.phase = 'dragging';
    this.publish();
  }

  /** O dedo foi para `y` (a coordenada da tela); `y0` é onde o arrasto começou. */
  move(y: number, y0: number, now = performance.now()): void {
    if (this.phase !== 'dragging') return;
    this.dy = y - y0;
    this.samples.push({ t: now, y });
    while (this.samples.length > 2 && now - (this.samples[0]?.t ?? now) > VELOCITY_WINDOW_MS) {
      this.samples.shift();
    }
    this.emitMove();
  }

  /** Velocidade vertical (px/ms; negativa sobe) pelos últimos movimentos. */
  private velocity(): number {
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    if (!first || !last || last.t === first.t) return 0;
    return (last.y - first.y) / (last.t - first.t);
  }

  /**
   * Solta: decide para onde vai. Quem chama abre ou fecha a URL conforme o resultado; a gaveta
   * recebe a posição de partida (`onRelease`) para animar dali.
   */
  end(): 'open' | 'close' {
    const offset = this.offset;
    const v = this.velocity();
    const h = this.height;
    let result: 'open' | 'close';
    if (this.source === 'handle') {
      if (v < -OPEN_VELOCITY) result = 'open';
      else if (v > CLOSE_VELOCITY) result = 'close';
      else result = offset < h * (1 - OPEN_PROGRESS) ? 'open' : 'close';
    } else if (v > CLOSE_VELOCITY) result = 'close';
    else if (v < -OPEN_VELOCITY) result = 'open';
    else result = offset > h * CLOSE_PROGRESS ? 'close' : 'open';
    this.phase = 'idle';
    this.intent = result;
    for (const listener of this.releases) listener(offset);
    this.publish();
    return result;
  }

  /** O arrasto foi interrompido (o sistema tomou o toque): volta a como estava. */
  cancel(): void {
    if (this.phase !== 'dragging') return;
    const result = this.source === 'sheet' ? 'open' : 'close';
    this.phase = 'idle';
    this.intent = result;
    for (const listener of this.releases) listener(this.offset);
    this.publish();
  }

  /** A URL alcançou a decisão (ou mudou por outro caminho): deixa de mandar na gaveta. */
  settle(): void {
    if (this.intent === null) return;
    this.intent = null;
    this.publish();
  }

  /** Quem muda a posição por imperativo (o elemento da gaveta). */
  onMove(listener: (offset: number, height: number) => void): () => void {
    this.moves.add(listener);
    return () => {
      this.moves.delete(listener);
    };
  }

  onRelease(listener: (offset: number) => void): () => void {
    this.releases.add(listener);
    return () => {
      this.releases.delete(listener);
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.changes.add(listener);
    return () => {
      this.changes.delete(listener);
    };
  };

  getSnapshot = (): string => this.snapshot;

  private emitMove(): void {
    for (const listener of this.moves) listener(this.offset, this.height);
  }

  private publish(): void {
    this.snapshot = `${this.phase}:${this.intent ?? ''}`;
    for (const listener of this.changes) listener();
  }
}

/** O canal de arrasto da tela da música (`MixerScreen`); `null` fora dela (o puxador só toca). */
export const TrainingDragContext = createContext<TrainingDrag | null>(null);

/** O estado do arrasto para o React: só muda ao começar, soltar e quando a URL alcança. */
export function useTrainingDragState(drag: TrainingDrag | null): {
  dragging: boolean;
  intent: Intent;
} {
  const none = 'idle:';
  const snapshot = useSyncExternalStore(
    drag ? drag.subscribe : () => () => undefined,
    drag ? drag.getSnapshot : () => none,
  );
  const [phase, intent] = snapshot.split(':');
  return {
    dragging: phase === 'dragging',
    intent: intent === 'open' || intent === 'close' ? intent : null,
  };
}

/** Os handlers de ponteiro do que arrasta (o puxador ou a alça da gaveta). */
export interface DragHandlers {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
}

/**
 * O gesto de arrastar (#249). `top` diz a borda de cima do que o dedo segura; `onDecide` recebe
 * `open` ou `close` ao soltar. Um toque sem arrastar não decide nada (o `click` cuida). Devolve
 * `wasDrag()`: depois de um arrasto, o `click` que o navegador manda a seguir deve ser ignorado.
 */
export function useDragGesture(
  drag: TrainingDrag | null,
  source: Source,
  top: () => number,
  onDecide: (result: 'open' | 'close') => void,
): { handlers: DragHandlers; wasDrag: () => boolean } {
  const state = useRef<{ id: number; y0: number; dragging: boolean } | null>(null);
  const moved = useRef(false);
  const decide = useRef(onDecide);
  useLayoutEffect(() => {
    decide.current = onDecide;
  });

  const finish = (end: () => void) => {
    state.current = null;
    end();
  };

  const handlers: DragHandlers = {
    onPointerDown: (event) => {
      if (!drag || event.button !== 0 || state.current) return;
      state.current = { id: event.pointerId, y0: event.clientY, dragging: false };
      moved.current = false;
    },
    onPointerMove: (event) => {
      const current = state.current;
      if (!drag || !current || current.id !== event.pointerId) return;
      if (!current.dragging) {
        // Só um arrasto para o lado certo começa: para cima no puxador, para baixo na gaveta.
        const dy = event.clientY - current.y0;
        const right = source === 'handle' ? dy < 0 : dy > 0;
        if (!right || Math.abs(dy) < DRAG_SLOP_PX) return;
        current.dragging = true;
        moved.current = true;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Sem captura (jsdom): o arrasto segue pelos eventos do próprio elemento.
        }
        drag.begin(source, top(), current.y0);
      }
      drag.move(event.clientY, current.y0);
    },
    onPointerUp: (event) => {
      const current = state.current;
      if (!drag || !current || current.id !== event.pointerId) return;
      finish(() => {
        if (current.dragging) decide.current(drag.end());
      });
    },
    onPointerCancel: (event) => {
      const current = state.current;
      if (!drag || !current || current.id !== event.pointerId) return;
      finish(() => {
        if (current.dragging) {
          drag.cancel();
          decide.current(source === 'sheet' ? 'open' : 'close');
        }
      });
    },
  };
  return { handlers, wasDrag: () => moved.current };
}
