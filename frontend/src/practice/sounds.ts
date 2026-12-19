import type { TipoDeSom } from './types';

/**
 * Os sons da tentativa, gerados uma vez por `AudioContext`: o clique é um estalo de seno (o mesmo
 * timbre do clique do Treino, ADR 0034) e o som do rudimento é uma batida de baqueta (ruído curto
 * filtrado), para os dois não se confundirem. O acento tem som próprio: mais grave e mais alto. O
 * enfeite é bem fraco, como a nota de enfeite tocada perto do pad.
 */

const CLICK_S = 0.05;
const STICK_S = 0.06;

interface StickSpec {
  /** Centro do filtro passa-faixa (Hz). */
  hz: number;
  gain: number;
}

const CLICK_HZ: Record<'clique' | 'cliqueForte', number> = { clique: 1100, cliqueForte: 1650 };
const STICK: Record<'toque' | 'acento' | 'enfeite', StickSpec> = {
  acento: { hz: 1800, gain: 0.95 },
  toque: { hz: 2600, gain: 0.4 },
  enfeite: { hz: 2600, gain: 0.18 },
};

function renderClick(ctx: BaseAudioContext, hz: number): AudioBuffer {
  const rate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.round(CLICK_S * rate));
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  const attack = Math.max(1, Math.round(0.0005 * rate));
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    data[i] =
      Math.sin(2 * Math.PI * hz * t) * Math.exp(-t * 70) * Math.min(1, (i + 1) / attack) * 0.9;
  }
  return buffer;
}

/** Pseudoaleatório fixo: o mesmo ruído a cada tentativa (e nos testes). */
function noise(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 2 ** 31 - 1;
  };
}

/** Ruído com decaimento rápido, passado num passa-faixa (biquad, Q 0,9) calculado aqui mesmo. */
function renderStick(ctx: BaseAudioContext, spec: StickSpec): AudioBuffer {
  const rate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.round(STICK_S * rate));
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  const w = (2 * Math.PI * spec.hz) / rate;
  const alpha = Math.sin(w) / (2 * 0.9);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha) / a0;
  const rnd = noise(7);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < length; i++) {
    const x = rnd() * (1 - i / length) ** 3;
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    data[i] = Math.max(-1, Math.min(1, y * spec.gain * 2.5));
  }
  return buffer;
}

export type SoundBank = Record<TipoDeSom, AudioBuffer>;

export function renderSounds(ctx: BaseAudioContext): SoundBank {
  return {
    clique: renderClick(ctx, CLICK_HZ.clique),
    cliqueForte: renderClick(ctx, CLICK_HZ.cliqueForte),
    toque: renderStick(ctx, STICK.toque),
    acento: renderStick(ctx, STICK.acento),
    enfeite: renderStick(ctx, STICK.enfeite),
  };
}
