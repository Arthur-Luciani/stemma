import { defaultPlan } from './ports/calibration';
import { outputDelayMs, heardTime } from './ports/clock';
import type { CalibrationPhase, Latency, InputPort } from './ports/types';
import { renderSounds } from './sounds';
import type { ScheduledSound } from './types';

/**
 * A calibração da entrada (#294, #298): o que a porta pede (o padrão é um compasso de contagem e
 * alguns cliques) num `AudioContext` próprio, aberto só enquanto mede. A pessoa bate junto, ou fica
 * em silêncio enquanto o microfone ouve o próprio app, e a porta mede. Fora do React, como o motor
 * da tentativa.
 */

const TICK_MS = 40;

export interface CalibrationProgress {
  /** Contando, medindo (MIDI), em silêncio ou batendo junto (microfone). */
  phase: CalibrationPhase;
  /** Tempo da vez dentro da fase, a partir de 1. */
  n: number;
  total: number;
}

export class CalibrationCancelled extends Error {
  constructor() {
    super('Calibração cancelada.');
    this.name = 'CalibrationCancelled';
  }
}

export interface CalibrationOptions {
  createContext?: () => AudioContext;
  /** O relógio de `performance.now()` (ms), para saber o que se ouve agora. */
  now?: () => number;
}

export class Calibration {
  private readonly createContext: () => AudioContext;
  private readonly now: () => number;
  private stopRun: (() => void) | null = null;

  constructor(options: CalibrationOptions = {}) {
    this.createContext = options.createContext ?? (() => new AudioContext());
    this.now = options.now ?? (() => performance.now());
  }

  get running(): boolean {
    return this.stopRun !== null;
  }

  /**
   * Toca os cliques e mede (chamar a partir de um toque: o navegador exige o gesto para o áudio).
   * Rejeita com `CalibrationCancelled` se cancelada, ou com o erro da porta se poucas batidas
   * casaram com o clique.
   */
  start(
    port: InputPort,
    onProgress: (p: CalibrationProgress) => void = () => undefined,
  ): Promise<Latency> {
    this.cancel();
    const plan = port.calibrationPlan?.() ?? defaultPlan();
    const ctx = this.createContext();
    void ctx.resume();
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const bank = renderSounds(ctx);
    const beatS = 60 / plan.bpm;
    const t0 = ctx.currentTime + plan.leadS;
    const sources: AudioBufferSourceNode[] = [];
    const sounds: ScheduledSound[] = [];
    for (const step of plan.steps) {
      const at = t0 + step.beat * beatS;
      const source = ctx.createBufferSource();
      source.buffer = bank[step.kind];
      source.connect(out);
      source.start(at);
      sources.push(source);
      if (step.measure) sounds.push({ t: at * 1000, kind: step.kind });
    }
    // A fase de cada tempo inteiro, e a posição dele dentro da fase.
    const phases = new Map<number, { phase: CalibrationPhase; n: number }>();
    const totals = new Map<CalibrationPhase, number>();
    for (const step of plan.steps) {
      if (!Number.isInteger(step.beat) || phases.has(step.beat)) continue;
      const n = (totals.get(step.phase) ?? 0) + 1;
      totals.set(step.phase, n);
      phases.set(step.beat, { phase: step.phase, n });
    }
    const lastBeat = Math.max(...plan.steps.map((p) => p.beat));
    const firstPhase = plan.steps[0]?.phase ?? 'count';
    const soundSchedule = { sounds };
    void port.start(ctx, soundSchedule);
    // O maior atraso de saída declarado enquanto mede (começa em 0 antes de o som sair).
    let outputMs = 0;

    return new Promise<Latency>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      let last = '';
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        if (timer !== null) clearTimeout(timer);
        timer = null;
        this.stopRun = null;
        port.stop();
        for (const s of sources) {
          try {
            s.stop();
          } catch {
            // Já tocou.
          }
          s.disconnect();
        }
        out.disconnect();
        ctx.close().catch(() => undefined);
      };
      this.stopRun = () => {
        close();
        reject(new CalibrationCancelled());
      };
      const tick = () => {
        // O tempo da vez é o que se ouve agora, não o que foi agendado (sai do alto-falante
        // depois): quem bate junto com o número na tela bate junto com o som.
        const heard = heardTime(ctx, this.now());
        outputMs = Math.max(outputMs, outputDelayMs(ctx));
        const k = Math.floor((heard - t0) / beatS);
        if (heard >= t0 + lastBeat * beatS + plan.tailS) {
          port.calibrate(soundSchedule).then(
            (lat) => {
              if (closed) return;
              close();
              resolve(outputMs > 0 ? { ...lat, outputMs } : lat);
            },
            (err: unknown) => {
              if (closed) return;
              close();
              reject(err instanceof Error ? err : new Error(String(err)));
            },
          );
          return;
        }
        const f = phases.get(Math.max(0, Math.min(lastBeat, k)));
        const p: CalibrationProgress = f
          ? { phase: f.phase, n: f.n, total: totals.get(f.phase) ?? f.n }
          : { phase: firstPhase, n: 1, total: totals.get(firstPhase) ?? 1 };
        const key = `${p.phase}${String(p.n)}`;
        if (key !== last) {
          last = key;
          onProgress(p);
        }
        timer = setTimeout(tick, TICK_MS);
      };
      tick();
    });
  }

  cancel(): void {
    this.stopRun?.();
  }
}

/** A calibração do app (uma de cada vez). */
export const calibration = new Calibration();
