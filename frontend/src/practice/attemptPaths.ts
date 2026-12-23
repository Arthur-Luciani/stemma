import type { RawAttempt } from '../api/types';
import { DrumMidiOutput } from './DrumMidiOutput';
import { HitRecorder } from './HitRecorder';
import { midiConnection, type MidiConnection } from './MidiConnection';
import { micPort, type MicPort } from './ports/mic';
import type { SoundOutput } from './SoundScheduler';
import { SpeakerOutput } from './SpeakerOutput';

/** A saída da tentativa: a bateria conectada, com o perfil que o PC achou para ela, ou o celular. */
export type AttemptOutput = { output: 'drum_midi'; profile: string } | { output: 'speaker' };

/** O que o bruto conta da tentativa inteira. */
export interface AttemptSpan {
  planId: string;
  calibrationId?: string;
  /** O primeiro tempo, no relógio da saída (ms). */
  t0: number;
  playedMs: number;
}

/** Um dos dois caminhos da tentativa: por onde os sons saem e por onde as batidas chegam. */
export interface AttemptPath {
  readonly output: SoundOutput;
  /** Passa a gravar. */
  record(): void;
  /** Continua gravando até as batidas dadas até `endMs` (relógio da saída) chegarem. */
  drain(endMs: number): Promise<void>;
  /** O bruto, como o PC recebe. */
  raw(span: AttemptSpan): RawAttempt;
  /** Corta o que ainda ia soar. */
  silence(): void;
  /** Para de gravar e solta a saída, daqui a `delayMs` se algo ainda soa. */
  close(delayMs?: number): void;
}

/**
 * Quanto a gravação da bateria passa do fim (ms): cada batida chega uns 40 ms depois de dada, com
 * mais uns 15 de variação (#322), e a última pode ter sido dada atrasada.
 */
export const DRUM_TAIL_MS = 150;

/** A bateria toca e manda as batidas, tudo no relógio de `performance.now()`. */
export class DrumPath implements AttemptPath {
  readonly output: DrumMidiOutput;
  private readonly profile: string;
  private readonly recorder: HitRecorder;
  private readonly stopFollowing: () => void;

  /** `onLost`: a bateria desconectou. */
  constructor(
    profile: string,
    onLost: () => void,
    now: () => number,
    connection: MidiConnection = midiConnection,
  ) {
    this.profile = profile;
    this.output = new DrumMidiOutput(connection, now);
    this.recorder = new HitRecorder(connection);
    this.stopFollowing = connection.onStateChange(() => {
      if (connection.state.kind !== 'connected') onLost();
    });
  }

  record(): void {
    this.recorder.start();
  }

  drain(endMs: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, endMs + DRUM_TAIL_MS - this.output.now());
    });
  }

  raw({ planId, calibrationId, t0, playedMs }: AttemptSpan): RawAttempt {
    return {
      plan_id: planId,
      ...(calibrationId ? { calibration_id: calibrationId } : {}),
      input: 'midi',
      output: 'drum_midi',
      profile: this.profile,
      played_ms: playedMs,
      t0_perf_ms: t0,
      sent: this.output.sent,
      hits: [...this.recorder.hits],
    };
  }

  silence(): void {
    // Cada som sai na hora dele: parar de mandar já basta.
  }

  close(): void {
    this.stopFollowing();
    this.recorder.stop();
  }
}

/** O celular toca pelo alto-falante e ouve o pad pelo microfone, no relógio do `AudioContext`. */
export class SpeakerPath implements AttemptPath {
  readonly output: SpeakerOutput;
  private readonly mic: MicPort;

  constructor(ctx: AudioContext, now: () => number, mic: MicPort = micPort) {
    this.output = new SpeakerOutput(ctx, now);
    this.mic = mic;
  }

  record(): void {
    this.output.recordClock();
    void this.mic.start(this.output.ctx, this.output.playedSounds);
  }

  drain(endMs: number): Promise<void> {
    return this.mic.drain(endMs);
  }

  raw({ planId, calibrationId, t0, playedMs }: AttemptSpan): RawAttempt {
    const tap = this.mic.profile?.tap;
    return {
      plan_id: planId,
      ...(calibrationId ? { calibration_id: calibrationId } : {}),
      input: 'microphone',
      output: 'speaker',
      played_ms: playedMs,
      t0: { ctx_s: t0 / 1000 },
      clock: this.output.clock,
      played: this.output.played,
      ...(tap != null ? { tap_db: tap } : {}),
      hits: [...this.mic.hits],
    };
  }

  silence(): void {
    this.output.silence();
  }

  close(delayMs = 0): void {
    this.mic.stop();
    this.output.close(delayMs);
  }
}
