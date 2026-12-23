import type { SoundSchedule, Hit } from '../types';
import { HitRecorder } from '../HitRecorder';
import { midiConnection, type MidiConnection } from '../MidiConnection';
import { scheduledClicks, CalibrationError, measureLatency } from './calibration';
import { sampleClock, pushPair, toContextTime, type ClockPair } from './clock';
import type { Measures } from './measures';
import type { Latency, InputPort } from './types';

/**
 * A ponte entre as batidas cruas e a tentativa de hoje (#332). O `AttemptEngine` e a calibração
 * ainda contam no relógio do áudio e com a latência já tirada; com o som pela bateria (#333) e a
 * calibração do PC (#334), o bruto do `HitRecorder` vai direto e esta porta sai, com a conversão de
 * relógio e o `setLatency`.
 *
 * Que peça foi só o PC sabe, e o formato de hoje não leva os bytes: até lá, a batida vai sem peça.
 */

/** O que o MIDI mede (o comparativo dos Ajustes lê daqui). */
export const MIDI_MEASURES: Measures = {
  time: 'measured',
  accent: 'measured',
  whereHit: true,
  hand: false,
};

/** A cada quanto a porta guarda um par dos relógios enquanto ouve (ms). */
const SAMPLE_MS = 200;

export class MidiPort implements InputPort {
  readonly id = 'midi' as const;
  readonly measures = MIDI_MEASURES;
  latency: Latency | null = null;

  private readonly recorder: HitRecorder;
  private readonly now: () => number;
  private readonly listeners = new Set<(b: Hit) => void>();
  private clock: AudioContext | null = null;
  private pairs: ClockPair[] = [];
  private sampler: ReturnType<typeof setInterval> | null = null;
  /** Batidas desde o `start`, no relógio do contexto, sem latência (para a calibração). */
  private rawTimes: number[] = [];

  constructor(
    connection: MidiConnection = midiConnection,
    now: () => number = () => performance.now(),
  ) {
    this.recorder = new HitRecorder(connection);
    this.now = now;
  }

  /** Uma nota tocada, no instante `p` (ms, relógio de `performance.now()`). */
  private emitHit(p: number, velocity: number): void {
    if (this.pairs.length === 0) this.sample();
    const c = toContextTime(p, this.pairs);
    if (c === null) return;
    this.rawTimes.push(c);
    const hit: Hit = { t: c - (this.latency?.ms ?? 0), force: velocity / 127, source: 'midi' };
    this.listeners.forEach((cb) => {
      cb(hit);
    });
  }

  private sample(): void {
    if (this.clock) pushPair(this.pairs, sampleClock(this.clock, this.now()));
  }

  // ------------------------------------------------------------ contrato da porta

  /** A agenda não importa ao MIDI: ele não ouve o próprio app, como o microfone. */
  start(clock: AudioContext): Promise<void> {
    this.stop();
    this.clock = clock;
    this.pairs = [];
    this.rawTimes = [];
    this.sample();
    this.sampler = setInterval(() => {
      this.sample();
    }, SAMPLE_MS);
    this.recorder.start((m) => {
      this.emitHit(m.t, m.bytes[2] ?? 0);
    });
    return Promise.resolve();
  }

  stop(): void {
    if (this.sampler !== null) clearInterval(this.sampler);
    this.sampler = null;
    this.clock = null;
    this.recorder.stop();
  }

  /** A latência guardada neste aparelho (ou `null` para não descontar nada). */
  setLatency(latency: Latency | null): void {
    this.latency = latency;
  }

  onHit(cb: (b: Hit) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  calibrate(soundSchedule: SoundSchedule): Promise<Latency> {
    const clicks = scheduledClicks(soundSchedule);
    const measured = measureLatency(this.rawTimes, clicks);
    if (!measured) {
      const matched = measureLatency(this.rawTimes, clicks, 0)?.hits ?? 0;
      return Promise.reject(new CalibrationError(matched, clicks.length));
    }
    this.latency = measured;
    return Promise.resolve(measured);
  }
}

/** A porta MIDI do app. */
export const midiPort = new MidiPort();
