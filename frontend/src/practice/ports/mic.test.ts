import { FakeMediaStream } from '../../test/mic';
import type { ScheduledSound } from '../types';
import { MIC_MEASURES, micPlan, MicPort, type MicEnvironment } from './mic';
import { MicCalibrationError, type MicProfile } from './micDetector';
import { record } from '../../test/micSim';

const RATE = 48000;
const DELAY = 550;

/** Um ambiente falso: o teste entrega o áudio "gravado" em pedaços de 1024 amostras. */
function fakeEnvironment(opts: { deny?: boolean } = {}) {
  let deliver: ((frame0: number, d: Float32Array) => void) | null = null;
  const streams: FakeMediaStream[] = [];
  const env: MicEnvironment = {
    getUserMedia: () => {
      if (opts.deny) {
        return Promise.reject(Object.assign(new Error('não'), { name: 'NotAllowedError' }));
      }
      const s = new FakeMediaStream();
      streams.push(s);
      return Promise.resolve(s as unknown as MediaStream);
    },
    record: (_ctx, _stream, onData) => {
      deliver = onData;
      return Promise.resolve(() => {
        deliver = null;
      });
    },
  };
  const playAudio = (x: Float32Array) => {
    for (let i = 0; i < x.length; i += 1024) deliver?.(i, x.subarray(i, i + 1024));
  };
  return { env, playAudio, streams, isOn: () => deliver !== null };
}

const ctx = { sampleRate: RATE } as unknown as AudioContext;

/** Os sons da calibração como a `Calibration` os agenda (relógio em ms, a partir de `t0`). */
function calibrationSounds(t0: number): ScheduledSound[] {
  const plan = micPlan();
  const beat = 60000 / plan.bpm;
  return plan.steps.map((p) => ({ t: t0 + p.beat * beat, kind: p.kind }));
}

async function calibratedPort(env: MicEnvironment, playAudio: (x: Float32Array) => void) {
  const port = new MicPort(() => env);
  const sounds = calibrationSounds(600);
  const taps = sounds.filter((s) => s.t >= 600 + 8 * 750).map((s) => ({ t: s.t + 5, amp: 0.3 }));
  await port.start(ctx, { sounds });
  playAudio(record({ rate: RATE, delay: DELAY, sounds, hits: taps, duration: 14_000 }));
  const lat = await port.calibrate({ sounds });
  port.stop();
  return { port, lat };
}

describe('porta do microfone (#298)', () => {
  it('declara que mede o tempo e estima o acento, sem onde bateu nem mão', () => {
    expect(MIC_MEASURES).toEqual({
      time: 'measured',
      accent: 'estimated',
      whereHit: false,
      hand: false,
    });
  });

  it('pede o microfone sem o processamento de voz, e fechar desliga', async () => {
    const { env, streams } = fakeEnvironment();
    const port = new MicPort(() => env);
    expect(port.state.kind).toBe('closed');
    await port.open();
    expect(port.state.kind).toBe('ready');
    port.close();
    expect(streams[0]?.tracks[0]?.stopped).toBe(true);
    expect(port.state.kind).toBe('closed');
  });

  it('microfone negado vira estado, sem gravar', async () => {
    const { env, isOn } = fakeEnvironment({ deny: true });
    const port = new MicPort(() => env);
    await port.start(ctx, { sounds: [] });
    expect(port.state.kind).toBe('denied');
    expect(isOn()).toBe(false);
  });

  it('sem navegador com microfone, sem suporte', () => {
    const port = new MicPort(() => ({ record: () => Promise.resolve(() => undefined) }));
    expect(port.state.kind).toBe('unsupported');
  });

  it('calibra pelo próprio clique e guarda o perfil na porta', async () => {
    const { env, playAudio } = fakeEnvironment();
    const { port, lat } = await calibratedPort(env, playAudio);
    expect(Math.abs(lat.ms - DELAY)).toBeLessThanOrEqual(1);
    expect(port.profile?.tap).not.toBeNull();
  });

  it('a calibração sem áudio falha dizendo que não ouviu o clique', async () => {
    const { env } = fakeEnvironment();
    const port = new MicPort(() => env);
    await port.start(ctx, { sounds: calibrationSounds(600) });
    await expect(port.calibrate({ sounds: calibrationSounds(600) })).rejects.toBeInstanceOf(
      MicCalibrationError,
    );
  });

  it('sem calibração não mede nada (ouviria o próprio app)', async () => {
    const { env, playAudio } = fakeEnvironment();
    const port = new MicPort(() => env);
    const sounds: ScheduledSound[] = [{ t: 1000, kind: 'accent' }];
    await port.start(ctx, { sounds });
    playAudio(
      record({ rate: RATE, delay: DELAY, sounds, hits: [{ t: 1000, amp: 0.4 }], duration: 3000 }),
    );
    expect(port.hits).toEqual([]);
  });

  /** Oito batidas a 80 BPM, em colcheias, 3 ms depois de cada nota; `click` toca a contagem. */
  async function playEight(click: boolean) {
    const { env, playAudio } = fakeEnvironment();
    const { port } = await calibratedPort(env, playAudio);
    const profile = port.profile as MicProfile;
    const t0 = 600 + 4 * 750;
    const sounds: ScheduledSound[] = [];
    if (click) {
      for (let k = 0; k < 4; k++)
        sounds.push({ t: 600 + k * 750, kind: k ? 'click' : 'strongClick' });
    }
    const struck: number[] = [];
    for (let k = 0; k < 8; k++) {
      const t = t0 + k * 375;
      sounds.push({ t, kind: k % 4 === 0 ? 'accent' : 'tap' });
      struck.push(t + 3);
    }
    await port.start(ctx, { sounds });
    const end = t0 + 8 * 375;
    const drained = port.drain(end);
    playAudio(
      record({
        rate: RATE,
        delay: DELAY,
        sounds,
        hits: struck.map((t, k) => ({ t, amp: k % 4 === 0 ? 0.7 : 0.3 })),
        duration: end + DELAY + 800,
      }),
    );
    await drained;
    return { port, profile, struck };
  }

  it('grava as batidas como ouviu, com o atraso medido e o volume, e drena as últimas', async () => {
    const { port, profile, struck } = await playEight(true);
    expect(port.hits).toHaveLength(8);
    port.hits.forEach((b, k) => {
      // O instante gravado, ainda com o atraso; quem o tira é o PC.
      expect(Math.abs(b.ctx_s * 1000 - DELAY - (struck[k] ?? 0))).toBeLessThanOrEqual(4);
      expect(Math.abs((b.mic_delay_ms ?? 0) - DELAY)).toBeLessThanOrEqual(1);
      const louder = b.level_db - (profile.tap ?? NaN);
      if (k % 4 === 0) expect(louder).toBeGreaterThanOrEqual(4.75);
      else expect(louder).toBeLessThan(4.75);
    });
    // Parar mantém as batidas, para o bruto; começar de novo zera.
    port.stop();
    expect(port.hits).toHaveLength(8);
    await port.start(ctx, { sounds: [] });
    expect(port.hits).toEqual([]);
  });

  it('com o Clique desligado não há atraso medido: a batida vai sem ele', async () => {
    const { port, struck } = await playEight(false);
    expect(port.hits).toHaveLength(8);
    port.hits.forEach((b, k) => {
      expect(Math.abs(b.ctx_s * 1000 - DELAY - (struck[k] ?? 0))).toBeLessThanOrEqual(4);
      expect(b).not.toHaveProperty('mic_delay_ms');
    });
  });

  it('drenar sem detector resolve na hora', async () => {
    const { env } = fakeEnvironment();
    const port = new MicPort(() => env);
    await expect(port.drain(1000)).resolves.toBeUndefined();
  });
});
