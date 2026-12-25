import type { CalibrationPlan, PlannedSound, RawCalibration, RawMicHit } from '../api/types';
import { DRUM_TAIL_MS } from './attemptPaths';
import { DrumMidiOutput } from './DrumMidiOutput';
import { HitRecorder } from './HitRecorder';
import { midiConnection, type MidiConnection } from './MidiConnection';
import { micPort, type MicPort } from './ports/mic';
import type { MicProfile } from './ports/micDetector';
import type { SoundOutput } from './SoundScheduler';
import { SpeakerOutput } from './SpeakerOutput';

/** O que calibrar: a bateria conectada, com o perfil que o PC achou para ela, ou o microfone. */
export type CalibrationTarget = { output: 'drum_midi'; profile: string } | { output: 'speaker' };

/**
 * Um dos dois caminhos da calibração (#334, ADR 0040): por onde a guia sai e por onde as batidas
 * chegam. O instante zero é o primeiro clique da rodada.
 */
export interface CalibrationPath {
  readonly output: SoundOutput;
  /** Do começo ao primeiro clique (ms). */
  readonly leadMs: number;
  /** O que toca antes da rodada, com a pessoa em silêncio. */
  readonly before: readonly PlannedSound[];
  /** Passa a gravar; `onHit` diz quando cada batida foi dada, no relógio da saída (ms). */
  record(onHit: (atMs: number) => void): void;
  /** Aprende com a parte em silêncio, em `learnAtMs`; lança `MicCalibrationError`. */
  readonly learnAtMs?: number;
  learn?(): void;
  /** Espera as batidas dadas até `endMs` (relógio da saída) chegarem. */
  drain(endMs: number): Promise<void>;
  /** O bruto, como o PC recebe. */
  raw(): RawCalibration;
  /** Como o celular ouve o app, com o volume de um toque; só no microfone. */
  profile?(plan: CalibrationPlan, t0: number): MicProfile | undefined;
  /** Corta o que ainda ia soar, para de gravar e solta a saída. */
  close(): void;
}

/** Tempo para pegar as baquetas entre o toque em Calibrar e o primeiro clique (ms). */
export const DRUM_LEAD_MS = 2500;

/** A bateria toca a guia e manda as batidas, tudo no relógio de `performance.now()`. */
export class DrumCalibrationPath implements CalibrationPath {
  readonly output: DrumMidiOutput;
  readonly leadMs = DRUM_LEAD_MS;
  readonly before = [];
  private readonly profileId: string;
  private readonly recorder: HitRecorder;
  private readonly stopFollowing: () => void;

  /** `onLost`: a bateria desconectou. */
  constructor(
    profileId: string,
    onLost: () => void,
    now: () => number,
    connection: MidiConnection = midiConnection,
  ) {
    this.profileId = profileId;
    this.output = new DrumMidiOutput(connection, now);
    this.recorder = new HitRecorder(connection);
    this.stopFollowing = connection.onStateChange(() => {
      if (connection.state.kind !== 'connected') onLost();
    });
  }

  record(onHit: (atMs: number) => void): void {
    this.recorder.start((m) => {
      onHit(m.t);
    });
  }

  drain(endMs: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, endMs + DRUM_TAIL_MS - this.output.now());
    });
  }

  raw(): RawCalibration {
    return {
      output: 'drum_midi',
      profile: this.profileId,
      sent: this.output.sent,
      hits: [...this.recorder.hits],
    };
  }

  close(): void {
    this.stopFollowing();
    this.recorder.stop();
  }
}

/**
 * A parte em silêncio do microfone, a 80 BPM: 8 cliques, com os sons do rudimento em rodízio no
 * contratempo. É como o detector aprende o que descartar do próprio app.
 */
export const SILENCE_BEAT_MS = 750;
export const SILENCE_BEATS = 8;
/** Entre a parte em silêncio e a rodada: o eco do último som chega, e a pessoa se prepara. */
export const ROUND_GAP_MS = 2000;
/** O microfone leva uns 100 ms para começar a gravar. */
const MIC_START_MS = 600;
/** O eco do último som chega até uns 1,2 s depois dele; daí ao primeiro clique, sobra 1 s. */
const LEARN_AT_MS = -ROUND_GAP_MS + 950;

const OFFBEAT: readonly Pick<PlannedSound, 'kind' | 'strong'>[] = [
  { kind: 'rudiment', strong: true },
  { kind: 'rudiment', strong: false },
  { kind: 'grace', strong: false },
];

export function silencePart(): PlannedSound[] {
  const start = -ROUND_GAP_MS - SILENCE_BEATS * SILENCE_BEAT_MS;
  return Array.from({ length: SILENCE_BEATS }, (_, b) => b).flatMap((b) => [
    {
      t_ms: start + b * SILENCE_BEAT_MS,
      kind: 'click' as const,
      strong: b % 4 === 0,
      count_in: true,
    },
    {
      ...(OFFBEAT[b % OFFBEAT.length] ?? { kind: 'rudiment', strong: false }),
      t_ms: start + (b + 0.5) * SILENCE_BEAT_MS,
      count_in: true,
    },
  ]);
}

/** O celular toca a guia pelo alto-falante e ouve o pad pelo microfone, no relógio do áudio. */
export class SpeakerCalibrationPath implements CalibrationPath {
  readonly output: SpeakerOutput;
  readonly before = silencePart();
  readonly leadMs = MIC_START_MS + SILENCE_BEATS * SILENCE_BEAT_MS + ROUND_GAP_MS;
  readonly learnAtMs = LEARN_AT_MS;
  private readonly mic: MicPort;
  private learned: MicProfile | null = null;
  private onHit: (atMs: number) => void = () => undefined;

  constructor(ctx: AudioContext, now: () => number, mic: MicPort = micPort) {
    this.output = new SpeakerOutput(ctx, now);
    this.mic = mic;
  }

  record(onHit: (atMs: number) => void): void {
    this.onHit = onHit;
    void this.mic.listen(this.output.ctx);
  }

  learn(): void {
    const profile = this.mic.learn(this.output.playedSounds, (hit) => {
      this.onHit(hit.ctx_s * 1000 - profile.latency);
    });
    this.learned = profile;
  }

  drain(endMs: number): Promise<void> {
    return this.mic.drain(endMs);
  }

  raw(): RawCalibration {
    const skip = this.before.length;
    const delay = this.learned?.latency;
    return {
      output: 'speaker',
      // O PC conhece a rodada; a parte em silêncio é só do celular.
      played: this.output.played.filter((p) => p.i >= skip).map((p) => ({ ...p, i: p.i - skip })),
      hits: this.mic.hits.map((h) => ({ ...h, ...(delay == null ? {} : { mic_delay_ms: delay }) })),
    };
  }

  profile(plan: CalibrationPlan, t0: number): MicProfile | undefined {
    if (!this.learned) return undefined;
    return { ...this.learned, tap: tapLevel(this.mic.hits, plan, t0 + this.learned.latency) };
  }

  close(): void {
    this.output.silence();
    this.mic.stop();
    this.output.close(0);
  }
}

/** De um clique ao outro na rodada (ms). */
export function clickInterval({ sounds }: CalibrationPlan): number {
  return (sounds[1]?.t_ms ?? 0) - (sounds[0]?.t_ms ?? 0);
}

/** Um quarto do espaço entre dois cliques: até aí da hora pedida, a batida é a da rodada. */
export function tapTolerance(plan: CalibrationPlan): number {
  return clickInterval(plan) / 4;
}

/**
 * O volume de um toque normal, a régua da força: a mediana das batidas da rodada (uma por espaço, a
 * mais perto do meio). `zeroMs` é quando o primeiro clique chega ao microfone.
 */
function tapLevel(
  hits: readonly RawMicHit[],
  plan: CalibrationPlan,
  zeroMs: number,
): number | null {
  const tolerance = tapTolerance(plan);
  const levels: number[] = [];
  for (const tap of plan.taps) {
    let best: RawMicHit | null = null;
    let bestDistance = tolerance;
    for (const h of hits) {
      const distance = Math.abs(h.ctx_s * 1000 - zeroMs - tap);
      if (distance > bestDistance) continue;
      best = h;
      bestDistance = distance;
    }
    if (best) levels.push(best.level_db);
  }
  if (levels.length === 0) return null;
  levels.sort((a, b) => a - b);
  return Math.round((levels[Math.floor(levels.length / 2)] ?? 0) * 10) / 10;
}
