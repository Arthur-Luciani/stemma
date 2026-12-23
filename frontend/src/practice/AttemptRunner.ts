import { createPracticePlan } from '../api/endpoints';
import type { PracticePlan, PracticePlanRequest, RawAttempt, Rudiment } from '../api/types';
import type { PlaybackState } from '../audio/AudioEngine';
import { DrumPath, SpeakerPath, type AttemptOutput, type AttemptPath } from './attemptPaths';
import { askPc } from './pcTimeout';
import {
  attemptGrid,
  COUNT_IN_BEATS,
  MIN_NOTES,
  nextChangeMs,
  notesPlayed,
  positionAt,
  type AttemptPosition,
} from './schedule';
import { SoundScheduler } from './SoundScheduler';
import { openContext } from './SpeakerOutput';
import { appTimer, type WakeTimer } from './wakeTimer';

/**
 * Conduz a tentativa (#293, #333, ADR 0040): pede a sequência ao PC, toca pelo `SoundScheduler`,
 * grava as batidas e, no fim, entrega o bruto. Sem a sequência ela não começa. Fica fora do React:
 * a tela só escuta. A tela do celular fica acesa pelo wake lock, que segue o `state`.
 */

/** O áudio fecha um pouco depois do fim, para o último som não ser cortado. */
const CLOSE_DELAY_MS = 250;

export type AttemptPhase =
  | 'idle'
  /** Esperando a sequência do PC. */
  | 'preparing'
  | 'counting'
  | 'playing'
  /** Acabou e espera as últimas batidas chegarem; a tela continua como no fim do tocando. */
  | 'finishing';

export type AttemptRequest = {
  rudiment: Rudiment;
  bpm: number;
  bars: number;
  click: boolean;
  /** A calibração que o PC desconta das batidas; sem ela, nada é descontado. */
  calibrationId?: string;
} & AttemptOutput;

/** O fim de uma tentativa: o bruto, ou `null` com menos de 8 notas. */
export interface AttemptEnd {
  raw: RawAttempt | null;
}

interface AttemptEvents {
  phase: AttemptPhase;
  view: AttemptPosition;
  end: AttemptEnd;
  /** Para o wake lock: "tocando" da contagem ao fim. */
  state: PlaybackState;
}

type Listener<T> = (payload: T) => void;

export interface AttemptRunnerOptions {
  createPath?: (output: AttemptOutput, onLost: () => void) => AttemptPath;
  requestPlan?: (body: PracticePlanRequest, signal: AbortSignal) => Promise<PracticePlan>;
  timer?: () => WakeTimer;
  /** O relógio de `performance.now()` (ms). */
  now?: () => number;
}

const IDLE_VIEW: AttemptPosition = { phase: 'count', countBeat: -1, bar: -1, beat: -1, slot: -1 };

interface Run {
  path: AttemptPath;
  /** Desiste da sequência que ainda não chegou. */
  abort: AbortController;
  calibrationId?: string;
  plan?: PracticePlan;
  scheduler?: SoundScheduler;
}

export class AttemptRunner {
  private readonly createPath: NonNullable<AttemptRunnerOptions['createPath']>;
  private readonly requestPlan: NonNullable<AttemptRunnerOptions['requestPlan']>;
  private readonly timer: () => WakeTimer;
  private readonly now: () => number;
  private readonly listeners: { [K in keyof AttemptEvents]: Set<Listener<AttemptEvents[K]>> } = {
    phase: new Set(),
    view: new Set(),
    end: new Set(),
    state: new Set(),
  };
  /** A tentativa da vez, até o fim ser entregue. */
  private run: Run | null = null;
  private click = true;
  private _phase: AttemptPhase = 'idle';
  private _view = IDLE_VIEW;

  constructor(options: AttemptRunnerOptions = {}) {
    this.now = options.now ?? (() => performance.now());
    this.createPath =
      options.createPath ??
      ((o, onLost) =>
        o.output === 'drum_midi'
          ? new DrumPath(o.profile, onLost, this.now)
          : new SpeakerPath(openContext(), this.now));
    this.requestPlan = options.requestPlan ?? createPracticePlan;
    this.timer = options.timer ?? appTimer;
  }

  get phase(): AttemptPhase {
    return this._phase;
  }

  get view(): AttemptPosition {
    return this._view;
  }

  get state(): PlaybackState {
    return this._phase === 'idle' ? 'idle' : 'playing';
  }

  on<K extends keyof AttemptEvents>(event: K, listener: Listener<AttemptEvents[K]>): () => void {
    const set: Set<Listener<AttemptEvents[K]>> = this.listeners[event];
    set.add(listener);
    return () => set.delete(listener);
  }

  /**
   * Começa a tentativa (chamar a partir do toque em Tocar: o navegador exige o gesto para o áudio).
   * Rejeita quando o PC não entrega a sequência, e aí nada toca.
   */
  async start(request: AttemptRequest): Promise<void> {
    this.cancel();
    const { rudiment, bpm, bars } = request;
    const run: Run = {
      path: this.createPath(request, () => {
        if (this.run === run) this.stop();
      }),
      abort: new AbortController(),
      calibrationId: request.calibrationId,
    };
    this.run = run;
    this.click = request.click;
    this.setPhase('preparing');
    let plan: PracticePlan;
    try {
      plan = await askPc(run.abort, (signal) =>
        this.requestPlan(
          {
            rudiment: rudiment.n,
            bpm,
            bars,
            output: request.output,
            ...(request.output === 'drum_midi' ? { profile: request.profile } : {}),
          },
          signal,
        ),
      );
    } catch (e) {
      // Cancelada enquanto esperava: não é erro.
      if (this.run !== run) return;
      this.cancel();
      throw e;
    }
    if (this.run !== run) return;
    run.plan = plan;
    const grid = attemptGrid(plan.slot_ms, rudiment.grid, bars);
    run.scheduler = new SoundScheduler({
      sounds: plan.sounds,
      leadMs: COUNT_IN_BEATS * grid.beatMs,
      durationMs: grid.durationMs,
      output: run.path.output,
      timer: this.timer(),
      now: this.now,
      click: this.click,
      onTime: (elapsedMs) => {
        const position = positionAt(grid, elapsedMs);
        if (position.phase === 'play') this.setPhase('playing');
        this.setView(position);
        return nextChangeMs(grid, position);
      },
      onEnd: (playedMs, whole) => {
        void this.finish(run, playedMs, whole);
      },
    });
    run.path.record();
    this.setPhase('counting');
    run.scheduler.start();
  }

  /** O botão Clique: liga e desliga o clique da tentativa (o som do rudimento continua). */
  setClick(on: boolean): void {
    this.click = on;
    this.run?.scheduler?.setClick(on);
  }

  /** Parar e ver: encerra antes. Até a contagem só cancela (nada foi tocado). */
  stop(): void {
    const { run } = this;
    if (!run || this._phase === 'finishing') return;
    if (this._phase === 'playing' && run.scheduler) {
      void this.finish(run, run.scheduler.elapsedMs, false);
    } else {
      this.cancel();
    }
  }

  /** Cancela sem entregar nada (Cancelar na contagem, sair da tela). */
  cancel(): void {
    const { run } = this;
    if (!run) return;
    this.run = null;
    run.abort.abort();
    run.scheduler?.stop();
    run.path.silence();
    run.path.close();
    this.setView(IDLE_VIEW);
    this.setPhase('idle');
  }

  private async finish(run: Run, playedMs: number, whole: boolean): Promise<void> {
    const { path, plan, scheduler } = run;
    if (this.run !== run || !plan || !scheduler) return;
    scheduler.stop();
    if (!whole) path.silence();
    this.setView(IDLE_VIEW);
    const enough = notesPlayed(plan.notes, playedMs) >= MIN_NOTES;
    if (enough) {
      this.setPhase('finishing');
      await path.drain(scheduler.t0 + playedMs);
      // Saiu da tela, ou tocou de novo, enquanto as últimas batidas chegavam.
      if (this.isOver(run)) return;
    }
    const raw = enough
      ? path.raw({
          planId: plan.plan_id,
          calibrationId: run.calibrationId,
          t0: scheduler.t0,
          playedMs,
        })
      : null;
    path.close(whole ? CLOSE_DELAY_MS : 0);
    this.run = null;
    this.setPhase('idle');
    this.emit('end', { raw });
  }

  private isOver(run: Run): boolean {
    return this.run !== run;
  }

  private setPhase(phase: AttemptPhase): void {
    if (phase === this._phase) return;
    const was = this.state;
    this._phase = phase;
    this.emit('phase', phase);
    if (this.state !== was) this.emit('state', this.state);
  }

  private setView(view: AttemptPosition): void {
    const v = this._view;
    if (v.phase === view.phase && v.countBeat === view.countBeat && v.slot === view.slot) return;
    this._view = view;
    this.emit('view', view);
  }

  private emit<K extends keyof AttemptEvents>(event: K, payload: AttemptEvents[K]): void {
    const set: Set<Listener<AttemptEvents[K]>> = this.listeners[event];
    for (const listener of set) listener(payload);
  }
}

/** A tentativa do app: uma de cada vez, como o `player`. */
export const attemptRunner = new AttemptRunner();
