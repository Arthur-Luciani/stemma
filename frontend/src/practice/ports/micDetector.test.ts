import { makePlan, rudimentByNumber } from '../../test/practicePlan';
import { soundKind } from '../SpeakerOutput';
import type { ScheduledSound } from '../types';
import {
  learnAppSound,
  MicCalibrationError,
  MicDetector,
  type MicHit,
  type MicProfile,
} from './micDetector';
import {
  calibratedProfile,
  record,
  SILENCE_MS,
  silenceSounds,
  type Scene,
} from '../../test/micSim';

const RATE = 48000;
const DELAY = 550;

/** O que o app toca numa tentativa, em ms, com o primeiro tempo em `t0` ms. */
function attemptSounds(n: number, bpm: number, bars: number, t0: number, click = true) {
  const plan = makePlan(rudimentByNumber(n), bpm, bars);
  const sounds = plan.sounds
    .filter((s) => click || s.kind !== 'click')
    .map((s): ScheduledSound => ({
      t: t0 + s.t_ms,
      kind: soundKind(s),
      ...(s.count_in && s.kind !== 'click' ? { countIn: true } : {}),
    }));
  return { plan, sounds, durationMs: (bars * 4 * 60000) / bpm };
}

function detectAll(
  x: Float32Array,
  sounds: readonly ScheduledSound[],
  profile: MicProfile,
  fixedDelay = false,
) {
  const d = new MicDetector({ rate: RATE, sounds: () => sounds, profile, fixedDelay });
  const out: MicHit[] = [];
  for (let i = 0; i < x.length; i += 1024) {
    out.push(...d.feed(i, x.subarray(i, Math.min(x.length, i + 1024))));
  }
  return { hits: out, detector: d };
}

/** Calibra numa cena com as mesmas condições da tentativa. */
const calibrate = (base: Partial<Scene> = {}): MicProfile =>
  calibratedProfile({ rate: RATE, delay: DELAY, ...base });

/** As batidas casadas com os instantes tocados (a até 10 ms), as que sobraram e os erros. */
function matchHits(hits: readonly MicHit[], played: readonly number[]) {
  const free = new Set(hits);
  const errors: number[] = [];
  for (const t of played) {
    let best: MicHit | null = null;
    for (const b of free)
      if (Math.abs(b.t - t) <= 10 && (!best || Math.abs(b.t - t) < Math.abs(best.t - t))) best = b;
    if (best) {
      free.delete(best);
      errors.push(best.t - t);
    }
  }
  return { found: errors.length, extras: [...free], errors };
}

describe('o que o microfone aprende em silêncio (#298, #334)', () => {
  const T0 = SILENCE_MS + 300;
  const sounds = silenceSounds(T0);
  const scene = { rate: RATE, delay: DELAY, sounds, hits: [], duration: T0 };

  it('mede o atraso pelo próprio clique e quanto cada som vaza', () => {
    const profile = learnAppSound(record(scene), 0, RATE, sounds);
    expect(Math.abs(profile.latency - DELAY)).toBeLessThanOrEqual(1);
    // O volume de um toque sai da rodada, depois.
    expect(profile.tap).toBeNull();
    // O acento vaza mais que o toque e o enfeite, que é o mais fraco.
    expect(Math.max(...profile.leak.accent)).toBeGreaterThan(Math.max(...profile.leak.grace));
  });

  it('com o relógio da gravação começando depois do zero', () => {
    const later = silenceSounds(T0 + 10_000);
    const profile = learnAppSound(record(scene), 10 * RATE, RATE, later);
    expect(Math.abs(profile.latency - DELAY)).toBeLessThanOrEqual(1);
  });

  it('falha quando não ouve o clique', () => {
    const x = record({ ...scene, appGain: 0 });
    expect(() => learnAppSound(x, 0, RATE, sounds)).toThrow(MicCalibrationError);
  });
});

describe('detecção das batidas no pad (#298)', () => {
  const PARADIDDLE = 16;

  it.each([
    ['alto-falante de celular', true],
    ['alto-falante que reproduz tudo', false],
  ])('não conta o clique nem o som do rudimento como batida (%s)', (_, small) => {
    const profile = calibrate({ smallSpeaker: small });
    const t0 = 300 + 4 * 750;
    const { sounds } = attemptSounds(PARADIDDLE, 80, 4, t0);
    const x = record({
      rate: RATE,
      delay: DELAY,
      sounds,
      hits: [],
      smallSpeaker: small,
      duration: t0 + 4 * 3000 + 1500,
    });
    const { hits, detector } = detectAll(x, sounds, profile);
    expect(hits).toEqual([]);
    // O atraso foi medido de novo na contagem.
    expect(Math.abs((detector.latency?.ms ?? 0) - DELAY)).toBeLessThanOrEqual(1);
    expect(detector.latency?.clicks).toBe(4);
  });

  it('com o volume de mídia mais alto que na calibração, ainda não ouve o próprio app', () => {
    const profile = calibrate({ appGain: 0.4 });
    const t0 = 300 + 4 * 750;
    const { sounds } = attemptSounds(PARADIDDLE, 80, 4, t0);
    const x = record({
      rate: RATE,
      delay: DELAY,
      sounds,
      hits: [],
      appGain: 1.2,
      duration: t0 + 12_000 + 1500,
    });
    const { hits, detector } = detectAll(x, sounds, profile);
    expect(detector.clickLevel ?? 0).toBeGreaterThan(profile.click + 8);
    expect(hits).toEqual([]);
  });

  it.each([
    [60, 16],
    [100, 16],
    [140, 1], // Single Stroke Roll em semicolcheias a 140
  ])('acha cada batida tocada junto com o clique e o som do rudimento (%i BPM)', (bpm, n) => {
    const profile = calibrate();
    const t0 = 300 + 4 * (60000 / bpm);
    const { plan, sounds, durationMs } = attemptSounds(n, bpm, 4, t0);
    // A pessoa toca cada nota principal com um desvio de até ±12 ms.
    const played = plan.notes.map((n, i) => t0 + n.t_ms + ((i * 7) % 25) - 12);
    const hits = plan.notes.map((n, i) => ({ t: played[i] ?? 0, amp: n.accent ? 0.6 : 0.3 }));
    const x = record({
      rate: RATE,
      delay: DELAY,
      sounds,
      hits,
      duration: t0 + durationMs + 1500,
    });
    const r = matchHits(detectAll(x, sounds, profile).hits, played);
    expect(r.found).toBe(played.length);
    expect(r.extras).toEqual([]);
    for (const e of r.errors) expect(Math.abs(e)).toBeLessThanOrEqual(3);
  });

  it('mede o atraso mesmo com a contagem mais rápida que ele (200 BPM)', () => {
    const profile = { ...calibrate(), latency: 300 };
    const t0 = 300 + 4 * 300;
    const { sounds } = attemptSounds(PARADIDDLE, 200, 2, t0);
    const x = record({
      rate: RATE,
      delay: DELAY,
      sounds,
      hits: [],
      duration: t0 + 2 * 1200 + 1500,
    });
    const { detector } = detectAll(x, sounds, profile);
    expect(Math.abs((detector.latency?.ms ?? 0) - DELAY)).toBeLessThanOrEqual(1);
  });

  it.each([
    ['celular', DELAY],
    ['computador', 60],
  ])('toca junto já no preparo e ainda mede o atraso na contagem (%s)', (_, delay) => {
    const profile = calibrate({ delay });
    const bpm = 80;
    const t0 = 400 + 4 * (60000 / bpm);
    // Flam: o enfeite antes do clique.
    const { plan, sounds, durationMs } = attemptSounds(20, bpm, 2, t0);
    const notes = plan.sounds.filter((s) => s.kind === 'rudiment');
    const played = notes.map((s, i) => t0 + s.t_ms + ((i * 5) % 13) - 6);
    const x = record({
      rate: RATE,
      delay,
      sounds,
      hits: played.map((t) => ({ t, amp: 0.35 })),
      duration: t0 + durationMs + 1500,
    });
    const { hits, detector } = detectAll(x, sounds, profile);
    expect(Math.abs((detector.latency?.ms ?? 0) - delay)).toBeLessThanOrEqual(1);
    expect(detector.latency?.clicks).toBe(4);
    // As batidas da tentativa saem todas (as do preparo a análise descarta).
    const inAttempt = played.filter((t) => t >= t0 - 50);
    const r = matchHits(
      hits.filter((b) => b.t >= t0 - 50),
      inAttempt,
    );
    expect(r.found).toBe(inAttempt.length);
    expect(r.extras).toEqual([]);
  });

  it('com o Clique desligado usa o atraso da calibração', () => {
    const profile = calibrate();
    const t0 = 300 + 4 * 750;
    const { plan, sounds } = attemptSounds(PARADIDDLE, 80, 2, t0, false);
    const played = plan.notes.map((n) => t0 + n.t_ms);
    const x = record({
      rate: RATE,
      delay: DELAY,
      sounds,
      hits: played.map((t) => ({ t, amp: 0.3 })),
      duration: t0 + 6000 + 1500,
    });
    const { hits, detector } = detectAll(x, sounds, profile);
    expect(detector.latency?.ms).toBe(profile.latency);
    const r = matchHits(hits, played);
    expect(r.found).toBe(played.length);
    expect(r.extras).toEqual([]);
  });

  it.each([15, 20, 30])('separa o enfeite a %i ms da principal', (dist) => {
    const profile = calibrate();
    const t0 = 300 + 4 * 750;
    const { plan, sounds } = attemptSounds(20, 60, 2, t0); // Flam
    const mains = plan.notes.map((n) => t0 + n.t_ms);
    const hits = mains.flatMap((t) => [
      { t: t - dist, amp: 0.12 },
      { t, amp: 0.4 },
    ]);
    const x = record({ rate: RATE, delay: DELAY, sounds, hits, duration: t0 + 8000 + 1500 });
    const r = matchHits(
      detectAll(x, sounds, profile).hits,
      hits.map((b) => b.t),
    );
    expect(r.found).toBe(hits.length);
    expect(r.extras).toEqual([]);
  });

  it('separa os dois enfeites do drag', () => {
    const profile = calibrate();
    const t0 = 300 + 4 * 750;
    const { plan, sounds } = attemptSounds(31, 60, 2, t0); // Drag
    const mains = plan.notes.map((n) => t0 + n.t_ms);
    const hits = mains.flatMap((t, i) =>
      i % 2 === 0
        ? [
            { t: t - 30, amp: 0.12 },
            { t: t - 15, amp: 0.12 },
            { t, amp: 0.4 },
          ]
        : [{ t, amp: 0.3 }],
    );
    const x = record({ rate: RATE, delay: DELAY, sounds, hits, duration: t0 + 8000 + 1500 });
    const r = matchHits(
      detectAll(x, sounds, profile).hits,
      hits.map((b) => b.t),
    );
    expect(r.found).toBe(hits.length);
    expect(r.extras).toEqual([]);
  });

  it('o volume separa o acento do toque', () => {
    const profile = calibrate();
    const tap = profile.tap ?? NaN;
    const t0 = 300 + 4 * 750;
    const { plan, sounds } = attemptSounds(PARADIDDLE, 80, 2, t0);
    const hits = plan.notes.map((n) => ({ t: t0 + n.t_ms, amp: n.accent ? 0.75 : 0.3 }));
    const x = record({ rate: RATE, delay: DELAY, sounds, hits, duration: t0 + 6000 + 1500 });
    const found = detectAll(x, sounds, profile).hits;
    expect(found).toHaveLength(hits.length);
    // O PC conta como forte a partir de 4,75 dB acima do toque (`mic_force.py`).
    found.forEach((b, i) => {
      if (plan.notes[i]?.accent) expect(b.db - tap).toBeGreaterThanOrEqual(4.75);
      else expect(b.db - tap).toBeLessThan(4.75);
    });
  });
});
