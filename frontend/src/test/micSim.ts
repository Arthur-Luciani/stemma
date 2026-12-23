import {
  ROUND_GAP_MS,
  SILENCE_BEAT_MS,
  SILENCE_BEATS,
  silencePart,
} from '../practice/calibrationPaths';
import {
  learnAppSound,
  MicDetector,
  syntheticHit,
  type MicProfile,
} from '../practice/ports/micDetector';
import { biquad, Cascade, median } from '../practice/ports/micDsp';
import { soundSamples } from '../practice/sounds';
import { soundKind } from '../practice/SpeakerOutput';
import type { ScheduledSound } from '../practice/types';

/**
 * Áudio sintético para os testes do microfone (#298): o que o microfone de um celular ouviria com
 * o app tocando pelo alto-falante e alguém batendo no pad perto dele.
 */
export interface Scene {
  rate: number;
  /** ms do alto-falante ao microfone. */
  delay: number;
  /** O que o app tocou, em ms no relógio do contexto. */
  sounds: readonly ScheduledSound[];
  /** As batidas no pad: o instante tocado (ms, no relógio do som que se ouvia) e a amplitude. */
  hits: readonly { t: number; amp: number }[];
  /** Quanto do som do app chega ao microfone (o alto-falante colado no microfone). */
  appGain?: number;
  /**
   * Alto-falante de celular: corta os graves (passa-alta em 500 Hz). `false` para o pior caso, um
   * alto-falante que reproduz tudo.
   */
  smallSpeaker?: boolean;
  noise?: number;
  /** ms gravados, desde o quadro 0. */
  duration: number;
}

export function record(c: Scene): Float32Array {
  const n = Math.round((c.duration / 1000) * c.rate);
  const app = new Float32Array(n);
  const cache = new Map<string, Float32Array>();
  for (const s of c.sounds) {
    let w = cache.get(s.kind);
    if (!w) {
      w = soundSamples(c.rate, s.kind);
      cache.set(s.kind, w);
    }
    const i0 = Math.round(((s.t + c.delay) / 1000) * c.rate);
    for (let i = 0; i < w.length && i0 + i < n; i++) {
      if (i0 + i >= 0) app[i0 + i] = (app[i0 + i] ?? 0) + (w[i] ?? 0);
    }
  }
  let heard: Float32Array = app;
  if (c.smallSpeaker !== false) {
    heard = new Cascade([
      biquad('hp', 500, 0.7071, c.rate),
      biquad('hp', 500, 0.7071, c.rate),
    ]).process(app);
  }
  const x = new Float32Array(n);
  const g = c.appGain ?? 0.6;
  for (let i = 0; i < n; i++) x[i] = (heard[i] ?? 0) * g;
  c.hits.forEach((b, k) => {
    const w = syntheticHit(c.rate, b.amp, 101 + k * 7);
    const i0 = Math.round(((b.t + c.delay) / 1000) * c.rate);
    for (let i = 0; i < w.length && i0 + i < n; i++) {
      if (i0 + i >= 0) x[i0 + i] = (x[i0 + i] ?? 0) + (w[i] ?? 0);
    }
  });
  let a = 12345;
  const noise = c.noise ?? 0.0005;
  for (let i = 0; i < n; i++) {
    a = (a * 1664525 + 1013904223) >>> 0;
    x[i] = (x[i] ?? 0) + (a / 2 ** 31 - 1) * noise;
  }
  return x;
}

/** Do começo da parte em silêncio da calibração ao primeiro clique da rodada (ms). */
export const SILENCE_MS = SILENCE_BEATS * SILENCE_BEAT_MS + ROUND_GAP_MS;

/** A parte em silêncio (#334) como sai no alto-falante, com o primeiro clique da rodada em `t0`. */
export function silenceSounds(t0: number): ScheduledSound[] {
  return silencePart().map((s) => ({
    t: t0 + s.t_ms,
    kind: soundKind(s),
    ...(s.kind === 'click' ? {} : { countIn: true as const }),
  }));
}

/** O perfil que a calibração deixaria nesta cena, com o volume de um toque de amplitude 0,3. */
export function calibratedProfile(scene: Pick<Scene, 'rate' | 'delay'> & Partial<Scene>) {
  const { rate, delay } = scene;
  const t0 = SILENCE_MS + 300;
  const sounds = silenceSounds(t0);
  const silence = record({ ...scene, sounds, hits: [], duration: t0 });
  const learned = learnAppSound(silence, 0, rate, sounds);
  const taps = Array.from({ length: 8 }, (_, k) => ({ t: 600 + k * 500, amp: 0.3 }));
  const x = record({ ...scene, sounds: [], hits: taps, duration: 4600 + delay });
  const detector = new MicDetector({
    rate,
    sounds: () => [],
    profile: learned,
    fixedDelay: true,
  });
  const levels: number[] = [];
  for (let i = 0; i < x.length; i += 1024) {
    levels.push(...detector.feed(i, x.subarray(i, i + 1024)).map((h) => h.db));
  }
  return { ...learned, tap: median(levels) } satisfies MicProfile;
}
