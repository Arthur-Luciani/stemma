import type { PlayedSounds } from '../types';
import { HitRecorder } from '../HitRecorder';
import { midiConnection, type MidiConnection } from '../MidiConnection';
import { playedClicks, CalibrationError, measureLatency } from './calibration';
import { sampleClock, pushPair, toContextTime, type ClockPair } from './clock';
import type { Measures } from './measures';
import type { Latency, InputPort } from './types';

/**
 * A ponte entre as batidas cruas e a calibração de hoje (#332), que ainda toca pelo celular e conta
 * no relógio do áudio. A tentativa não passa por aqui: o bruto do `HitRecorder` vai direto (#333).
 * Com a calibração do PC (#334) esta porta sai, com a conversão de relógio.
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
  private readonly recorder: HitRecorder;
  private readonly now: () => number;
  private clock: AudioContext | null = null;
  private pairs: ClockPair[] = [];
  private sampler: ReturnType<typeof setInterval> | null = null;
  /** Batidas desde o `start`, no relógio do contexto. */
  private rawTimes: number[] = [];

  constructor(
    connection: MidiConnection = midiConnection,
    now: () => number = () => performance.now(),
  ) {
    this.recorder = new HitRecorder(connection);
    this.now = now;
  }

  /** Uma nota tocada, no instante `p` (ms, relógio de `performance.now()`). */
  private addHit(p: number): void {
    if (this.pairs.length === 0) this.sample();
    const c = toContextTime(p, this.pairs);
    if (c !== null) this.rawTimes.push(c);
  }

  private sample(): void {
    if (this.clock) pushPair(this.pairs, sampleClock(this.clock, this.now()));
  }

  // ------------------------------------------------------------ contrato da porta

  /** O que o app toca não importa ao MIDI: ele não ouve o próprio app, como o microfone. */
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
      this.addHit(m.t);
    });
    return Promise.resolve();
  }

  stop(): void {
    if (this.sampler !== null) clearInterval(this.sampler);
    this.sampler = null;
    this.clock = null;
    this.recorder.stop();
  }

  calibrate(played: PlayedSounds): Promise<Latency> {
    const clicks = playedClicks(played);
    const measured = measureLatency(this.rawTimes, clicks);
    if (!measured) {
      const matched = measureLatency(this.rawTimes, clicks, 0)?.hits ?? 0;
      return Promise.reject(new CalibrationError(matched, clicks.length));
    }
    return Promise.resolve(measured);
  }
}

/** A porta MIDI do app. */
export const midiPort = new MidiPort();
