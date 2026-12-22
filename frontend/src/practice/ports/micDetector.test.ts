import { makeRudiments } from '../../test/fixtures';
import { planAttempt } from '../schedule';
import type { ScheduledSound, SoundKind } from '../types';
import {
  analyzeCalibration,
  MicDetector,
  MicCalibrationError,
  estimatedForce,
  type MicHit,
  type MicProfile,
} from './micDetector';
import { record, type Scene } from '../../test/micSim';

const RATE = 48000;
const DELAY = 550;

const rud = (n: number) => {
  const r = makeRudiments().find((x) => x.n === n);
  if (!r) throw new Error(`rudimento ${String(n)}`);
  return r;
};

/** A calibração: 8 tempos em silêncio (clique e os sons do rudimento) e 8 cliques para bater junto. */
function calibrationSounds(t0: number, beat = 750): ScheduledSound[] {
  const sounds: ScheduledSound[] = [];
  const offbeat: SoundKind[] = [
    'accent',
    'tap',
    'grace',
    'accent',
    'tap',
    'grace',
    'accent',
    'tap',
  ];
  for (let b = 0; b < 16; b++) {
    sounds.push({ t: t0 + b * beat, kind: b % 4 === 0 ? 'strongClick' : 'click' });
    if (b < 8) sounds.push({ t: t0 + (b + 0.5) * beat, kind: offbeat[b] ?? 'tap' });
  }
  return sounds;
}

/** A agenda de uma tentativa, em ms, com o primeiro tempo em `t0` ms. */
function attemptSounds(n: number, bpm: number, bars: number, t0: number, click = true) {
  const plan = planAttempt(rud(n), bpm, bars);
  const sounds: ScheduledSound[] = [];
  if (click)
    for (const s of [...plan.countIn, ...plan.clicks])
      sounds.push({ t: t0 + s.t * 1000, kind: s.kind });
  // O som do rudimento no compasso da contagem (preparo), como o motor toca.
  for (const s of plan.countInNotes)
    sounds.push({ t: t0 + s.t * 1000, kind: s.kind, countIn: true as const });
  for (const s of plan.notes) sounds.push({ t: t0 + s.t * 1000, kind: s.kind });
  return { plan, sounds };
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
function calibrate(base: Partial<Scene> = {}): MicProfile {
  const sounds = calibrationSounds(300);
  const taps = sounds
    .filter((s, i) => i >= 0 && s.t >= 300 + 8 * 750)
    .map((s) => ({ t: s.t + 8, amp: 0.3 }));
  const x = record({ rate: RATE, delay: DELAY, sounds, hits: taps, duration: 13_500, ...base });
  return analyzeCalibration(x, 0, RATE, sounds).profile;
}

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

describe('calibração do microfone (#298)', () => {
  it('mede o atraso pelo próprio clique, quanto cada som vaza e o volume de um toque', () => {
    const sounds = calibrationSounds(300);
    const taps = sounds.filter((s) => s.t >= 300 + 8 * 750).map((s) => ({ t: s.t + 8, amp: 0.3 }));
    const x = record({ rate: RATE, delay: DELAY, sounds, hits: taps, duration: 13_500 });
    const r = analyzeCalibration(x, 0, RATE, sounds);
    expect(Math.abs(r.profile.latency - DELAY)).toBeLessThanOrEqual(1);
    expect(r.latency.hits).toBe(8);
    expect(r.taps).toBe(8);
    expect(r.profile.tap).not.toBeNull();
    // O acento vaza mais que o toque e o enfeite, que é o mais fraco.
    expect(Math.max(...r.profile.leak.accent)).toBeGreaterThan(Math.max(...r.profile.leak.grace));
  });

  it('com o relógio da gravação começando depois do zero', () => {
    const sounds = calibrationSounds(300).map((s) => ({ ...s, t: s.t + 10_000 }));
    const taps = sounds.filter((s) => s.t >= 10_300 + 8 * 750).map((s) => ({ t: s.t, amp: 0.3 }));
    const scene = record({
      rate: RATE,
      delay: DELAY,
      sounds: sounds.map((s) => ({ ...s, t: s.t - 10_000 })),
      hits: taps.map((b) => ({ ...b, t: b.t - 10_000 })),
      duration: 13_500,
    });
    const r = analyzeCalibration(scene, 10 * RATE, RATE, sounds);
    expect(Math.abs(r.profile.latency - DELAY)).toBeLessThanOrEqual(1);
  });

  it('falha quando não ouve o clique', () => {
    const sounds = calibrationSounds(300);
    const x = record({
      rate: RATE,
      delay: DELAY,
      sounds,
      hits: [],
      appGain: 0,
      duration: 13_500,
    });
    expect(() => analyzeCalibration(x, 0, RATE, sounds)).toThrow(MicCalibrationError);
  });

  it('falha quando a pessoa não bate junto', () => {
    const sounds = calibrationSounds(300);
    const x = record({ rate: RATE, delay: DELAY, sounds, hits: [], duration: 13_500 });
    try {
      analyzeCalibration(x, 0, RATE, sounds);
      throw new Error('devia falhar');
    } catch (e) {
      expect(e).toBeInstanceOf(MicCalibrationError);
      expect((e as MicCalibrationError).reason).toBe('hits');
      expect((e as MicCalibrationError).found).toBe(0);
    }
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
    expect(detector.latency?.hits).toBe(4);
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
    const { plan, sounds } = attemptSounds(n, bpm, 4, t0);
    // A pessoa toca cada nota principal com um desvio de até ±12 ms.
    const played = plan.mainTimes.map((s, i) => t0 + s * 1000 + ((i * 7) % 25) - 12);
    const accents = new Set(
      plan.notes.filter((s) => s.kind === 'accent').map((s) => Math.round(s.t * 1000)),
    );
    const hits = plan.mainTimes.map((s, i) => ({
      t: played[i] ?? 0,
      amp: accents.has(Math.round(s * 1000)) ? 0.6 : 0.3,
    }));
    const x = record({
      rate: RATE,
      delay: DELAY,
      sounds,
      hits,
      duration: t0 + plan.durationS * 1000 + 1500,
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
    const { plan, sounds } = attemptSounds(20, bpm, 2, t0); // Flam: o enfeite antes do clique
    const notes = [...plan.countInNotes, ...plan.notes].filter((s) => s.kind !== 'grace');
    const played = notes.map((s, i) => t0 + s.t * 1000 + ((i * 5) % 13) - 6);
    const x = record({
      rate: RATE,
      delay,
      sounds,
      hits: played.map((t) => ({ t, amp: 0.35 })),
      duration: t0 + plan.durationS * 1000 + 1500,
    });
    const { hits, detector } = detectAll(x, sounds, profile);
    expect(Math.abs((detector.latency?.ms ?? 0) - delay)).toBeLessThanOrEqual(1);
    expect(detector.latency?.hits).toBe(4);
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
    const played = plan.mainTimes.map((s) => t0 + s * 1000);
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
    const mains = plan.mainTimes.map((s) => t0 + s * 1000);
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
    const mains = plan.mainTimes.map((s) => t0 + s * 1000);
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

  it('a força estimada separa o acento do toque', () => {
    const profile = calibrate();
    expect(profile.tap).not.toBeNull();
    const tap = profile.tap ?? 0;
    const t0 = 300 + 4 * 750;
    const { plan, sounds } = attemptSounds(PARADIDDLE, 80, 2, t0);
    const accents = new Set(
      plan.notes.filter((s) => s.kind === 'accent').map((s) => Math.round(s.t * 1000)),
    );
    const hits = plan.mainTimes.map((s) => ({
      t: t0 + s * 1000,
      amp: accents.has(Math.round(s * 1000)) ? 0.75 : 0.3,
    }));
    const x = record({ rate: RATE, delay: DELAY, sounds, hits, duration: t0 + 6000 + 1500 });
    const found = detectAll(x, sounds, profile).hits;
    expect(found).toHaveLength(hits.length);
    found.forEach((b, i) => {
      const f = estimatedForce(b.db, tap);
      if ((hits[i]?.amp ?? 0) > 0.5) expect(f).toBeGreaterThanOrEqual(0.66);
      else expect(f).toBeLessThan(0.66);
    });
  });
});
