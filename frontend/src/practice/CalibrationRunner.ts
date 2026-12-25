import { createCalibration, getCalibrationPlan } from '../api/endpoints';
import type { Calibration, CalibrationPlan, RawCalibration } from '../api/types';
import type { PlaybackState } from '../audio/AudioEngine';
import {
  DrumCalibrationPath,
  SILENCE_BEAT_MS,
  SILENCE_BEATS,
  SpeakerCalibrationPath,
  clickInterval,
  tapTolerance,
  type CalibrationPath,
  type CalibrationTarget,
} from './calibrationPaths';
import { askPc } from './pcTimeout';
import type { MicProfile } from './ports/micDetector';
import { SoundScheduler } from './SoundScheduler';
import { openContext } from './SpeakerOutput';
import { appTimer, type WakeTimer } from './wakeTimer';

/**
 * Conduz a calibração (#334, ADR 0040): pede a rodada ao PC, toca a guia, grava as batidas que a
 * pessoa dá junto com os cliques (bateria, #349) ou entre eles (microfone) e manda o bruto. A conta
 * é do PC. No microfone, antes da rodada, o celular se ouve em silêncio. Fica fora do React, como o
 * `AttemptRunner`.
 */

/** Onde a calibração está, para a tela. */
export type CalibrationStep =
  /** Esperando a rodada do PC. */
  | { kind: 'preparing' }
  /** Só no microfone: o app se ouve, e ninguém bate. */
  | { kind: 'silence'; n: number; total: number }
  | {
      kind: 'round';
      /** Onde a pessoa bate: junto com o clique ou no espaço entre dois. */
      tapOn: CalibrationPlan['tap_on'];
      /** A batida da vez (0 = a primeira); −1 enquanto é só para ouvir. */
      tap: number;
      /**
       * O tempo da vez; 0 antes do primeiro clique. Junto com o clique, de 1 a 4, um por clique; no
       * espaço, no 1 toca o clique e no 2 a pessoa bate.
       */
      beat: number;
      /** Que batidas já chegaram perto da hora. Quem decide se valeram é o PC. */
      heard: readonly boolean[];
    }
  /** O PC está medindo. */
  | { kind: 'measuring' };

export interface CalibrationResult {
  calibration: Calibration;
  /** Como o celular ouve o app; só no microfone. */
  profile?: MicProfile;
}

export class CalibrationCancelled extends Error {
  constructor() {
    super('Calibração cancelada.');
    this.name = 'CalibrationCancelled';
  }
}

/** Parou no meio: a bateria caiu, ou a página ficou parada (a pessoa trocou de app). */
export class CalibrationInterrupted extends Error {
  constructor(readonly reason: 'drum_lost' | 'page_frozen') {
    super('A calibração parou no meio.');
    this.name = 'CalibrationInterrupted';
  }
}

export interface CalibrationRunnerOptions {
  createPath?: (target: CalibrationTarget, onLost: () => void) => CalibrationPath;
  requestPlan?: (profile: string | null, signal: AbortSignal) => Promise<CalibrationPlan>;
  save?: (body: RawCalibration, signal: AbortSignal) => Promise<Calibration>;
  timer?: () => WakeTimer;
  /** O relógio de `performance.now()` (ms). */
  now?: () => number;
}

interface Run {
  path: CalibrationPath;
  abort: AbortController;
  /** Encerra com erro de qualquer ponto. */
  fail: (error: Error) => void;
  scheduler?: SoundScheduler;
}

export class CalibrationRunner {
  private readonly createPath: NonNullable<CalibrationRunnerOptions['createPath']>;
  private readonly requestPlan: NonNullable<CalibrationRunnerOptions['requestPlan']>;
  private readonly save: NonNullable<CalibrationRunnerOptions['save']>;
  private readonly timer: () => WakeTimer;
  private readonly now: () => number;
  private readonly stateListeners = new Set<(state: PlaybackState) => void>();
  private run: Run | null = null;

  constructor(options: CalibrationRunnerOptions = {}) {
    this.now = options.now ?? (() => performance.now());
    this.createPath =
      options.createPath ??
      ((target, onLost) =>
        target.output === 'drum_midi'
          ? new DrumCalibrationPath(target.profile, onLost, this.now)
          : new SpeakerCalibrationPath(openContext(), this.now));
    this.requestPlan = options.requestPlan ?? getCalibrationPlan;
    this.save = options.save ?? createCalibration;
    this.timer = options.timer ?? appTimer;
  }

  /** Para o wake lock: a pessoa está com as baquetas na mão, e a tela não pode apagar. */
  get state(): PlaybackState {
    return this.run ? 'playing' : 'idle';
  }

  on(_event: 'state', listener: (state: PlaybackState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /**
   * Calibra (chamar a partir do toque: o navegador exige o gesto para o áudio). Rejeita com
   * `CalibrationCancelled`, `CalibrationInterrupted`, `MicCalibrationError` ou o erro do PC.
   */
  async start(
    target: CalibrationTarget,
    onStep: (step: CalibrationStep) => void = () => undefined,
  ): Promise<CalibrationResult> {
    this.cancel();
    let fail: Run['fail'] = () => undefined;
    const failed = new Promise<never>((_, reject) => {
      fail = reject;
    });
    const path = this.createPath(target, () => {
      fail(new CalibrationInterrupted('drum_lost'));
    });
    const run: Run = { path, abort: new AbortController(), fail };
    this.setRun(run);
    try {
      return await Promise.race([this.conduct(run, target, onStep), failed]);
    } finally {
      this.end(run);
    }
  }

  cancel(): void {
    const { run } = this;
    if (!run) return;
    run.fail(new CalibrationCancelled());
    this.end(run);
  }

  private async conduct(
    run: Run,
    target: CalibrationTarget,
    onStep: (step: CalibrationStep) => void,
  ): Promise<CalibrationResult> {
    const { path, abort } = run;
    onStep({ kind: 'preparing' });
    const plan = await askPc(abort, (signal) =>
      this.requestPlan(target.output === 'drum_midi' ? target.profile : null, signal),
    );
    abort.signal.throwIfAborted();
    // No espaço, o último clique já fecha a última batida; junto com ele, ela ainda pode atrasar.
    const endMs = Math.max(
      plan.sounds.at(-1)?.t_ms ?? 0,
      (plan.taps.at(-1) ?? 0) + clickInterval(plan) / 2,
    );
    const t0 = await this.play(run, plan, endMs, onStep);
    await path.drain(t0 + endMs);
    abort.signal.throwIfAborted();
    onStep({ kind: 'measuring' });
    const profile = path.profile?.(plan, t0);
    const calibration = await askPc(abort, (signal) => this.save(path.raw(), signal));
    return { calibration, ...(profile ? { profile } : {}) };
  }

  /** Toca até `endMs` e devolve quando o primeiro saiu, no relógio da saída. */
  private play(
    run: Run,
    plan: CalibrationPlan,
    endMs: number,
    onStep: (step: CalibrationStep) => void,
  ): Promise<number> {
    const { path } = run;
    const { taps } = plan;
    const tolerance = tapTolerance(plan);
    const heard = taps.map(() => false);
    let last = '';
    let elapsed = -Infinity;
    let learned = path.learn === undefined;
    const report = () => {
      const step = stepAt(path, plan, elapsed, heard);
      const key = JSON.stringify(step);
      if (key === last) return;
      last = key;
      onStep(step);
    };
    return new Promise((resolve, reject) => {
      const scheduler = new SoundScheduler({
        sounds: [...path.before, ...plan.sounds],
        leadMs: path.leadMs,
        durationMs: endMs,
        output: path.output,
        timer: this.timer(),
        now: this.now,
        click: true,
        onTime: (ms) => {
          elapsed = ms;
          if (!learned && ms >= (path.learnAtMs ?? 0)) {
            learned = true;
            try {
              path.learn?.();
            } catch (e) {
              scheduler.stop();
              reject(e instanceof Error ? e : new Error(String(e)));
              return Infinity;
            }
          }
          report();
          // A tela não acende no tempo exato: basta a olhada de sempre no relógio.
          return Infinity;
        },
        onEnd: (_, whole) => {
          if (whole) resolve(scheduler.t0);
          else reject(new CalibrationInterrupted('page_frozen'));
        },
      });
      run.scheduler = scheduler;
      path.record((atMs) => {
        const i = taps.findIndex((tap) => Math.abs(atMs - scheduler.t0 - tap) <= tolerance);
        if (i < 0) return;
        heard[i] = true;
        report();
      });
      scheduler.start();
    });
  }

  private end(run: Run): void {
    if (this.run !== run) return;
    this.setRun(null);
    run.abort.abort();
    run.scheduler?.stop();
    run.path.close();
  }

  private setRun(run: Run | null): void {
    this.run = run;
    for (const listener of this.stateListeners) listener(this.state);
  }
}

/** Os números que os cliques contam na tela quando a pessoa bate junto com eles. */
const BEATS = 4;

function stepAt(
  path: CalibrationPath,
  plan: CalibrationPlan,
  elapsedMs: number,
  heard: readonly boolean[],
): CalibrationStep {
  const silenceStart = path.before[0]?.t_ms;
  if (silenceStart !== undefined) {
    const beat = Math.floor((elapsedMs - silenceStart) / SILENCE_BEAT_MS);
    if (beat < SILENCE_BEATS) {
      return { kind: 'silence', n: Math.max(0, beat) + 1, total: SILENCE_BEATS };
    }
  }
  const { sounds, taps, tap_on: tapOn } = plan;
  // A vez de cada batida começa meio intervalo antes dela: no espaço, é no clique que o abre.
  const half = clickInterval(plan) / 2;
  const tap = taps.filter((t) => t - half <= elapsedMs).length - 1;
  const clicks = sounds.filter((s) => s.t_ms <= elapsedMs).length;
  let beat = 0;
  if (clicks > 0) {
    const tapAt = taps[tap];
    if (tapOn === 'click') beat = ((clicks - 1) % BEATS) + 1;
    else beat = tapAt !== undefined && elapsedMs >= tapAt ? 2 : 1;
  }
  return { kind: 'round', tapOn, tap, beat, heard: [...heard] };
}

/** A calibração do app: uma de cada vez, como a tentativa. */
export const calibrationRunner = new CalibrationRunner();
