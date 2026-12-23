import { ApiError } from '../api/client';
import type { Calibration, RawCalibration } from '../api/types';
import { FakeAudioContext } from '../test/audio';
import { FakeMediaStream } from '../test/mic';
import { record, SILENCE_MS } from '../test/micSim';
import { FakeDrum } from '../test/midi';
import { CALIBRATION_GAP_MS, makeCalibrationPlan } from '../test/practicePlan';
import { DRUM_TAIL_MS } from './attemptPaths';
import {
  DRUM_LEAD_MS,
  DrumCalibrationPath,
  silencePart,
  SpeakerCalibrationPath,
} from './calibrationPaths';
import {
  CalibrationCancelled,
  CalibrationInterrupted,
  CalibrationRunner,
  type CalibrationStep,
} from './CalibrationRunner';
import { MidiConnection } from './MidiConnection';
import { MicPort } from './ports/mic';
import { MicCalibrationError } from './ports/micDetector';
import { START_LEAD_MS } from './SoundScheduler';
import { soundKind } from './SpeakerOutput';
import { PageTimer } from './wakeTimer';

type DrumRaw = Extract<RawCalibration, { output: 'drum_midi' }>;
type SpeakerRaw = Extract<RawCalibration, { output: 'speaker' }>;

const SAVED: Calibration = { id: 'c1', constant_ms: -42, spread_ms: 5.5 };
/** Do primeiro ao último clique. */
const ROUND_MS = 12 * CALIBRATION_GAP_MS;
const now = () => performance.now();

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('calibração pela bateria (#334)', () => {
  /** Do toque em Calibrar ao primeiro clique. */
  const LEAD = START_LEAD_MS + DRUM_LEAD_MS;

  async function setup() {
    const drum = new FakeDrum();
    const connection = new MidiConnection(() => ({ bluetooth: drum.bluetooth, now }));
    await connection.connect();
    const requestPlan = vi.fn(() => Promise.resolve(makeCalibrationPlan({ drum: true })));
    const save = vi.fn<(body: RawCalibration) => Promise<Calibration>>(() =>
      Promise.resolve(SAVED),
    );
    const runner = new CalibrationRunner({
      createPath: (_, onLost) => new DrumCalibrationPath('td07', onLost, now, connection),
      requestPlan,
      save,
      timer: () => new PageTimer(),
    });
    const steps: CalibrationStep[] = [];
    const start = () =>
      runner.start({ output: 'drum_midi', profile: 'td07' }, (s) => steps.push(s));
    return { drum, runner, requestPlan, save, steps, start };
  }

  it('toca a guia, grava as batidas entre os cliques e guarda o que o PC mediu', async () => {
    const s = await setup();
    const done = s.start();
    expect(s.runner.state).toBe('playing');
    await vi.advanceTimersByTimeAsync(0);
    expect(s.requestPlan).toHaveBeenCalledWith('td07', expect.any(AbortSignal) as AbortSignal);
    expect(s.steps).toEqual([
      { kind: 'preparing' },
      { kind: 'round', gap: -1, beat: 0, heard: Array<boolean>(12).fill(false) },
    ]);
    // Um tempo para pegar as baquetas antes do primeiro clique.
    await vi.advanceTimersByTimeAsync(LEAD - 50);
    expect(s.drum.received).toEqual([]);
    await vi.advanceTimersByTimeAsync(50);
    // Doze batidas, 42 ms depois do meio.
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(CALIBRATION_GAP_MS / 2 + 42);
      s.drum.hit(38, 90, now());
      await vi.advanceTimersByTimeAsync(CALIBRATION_GAP_MS / 2 - 42);
    }
    await vi.advanceTimersByTimeAsync(DRUM_TAIL_MS + 50);
    await expect(done).resolves.toEqual({ calibration: SAVED });

    const raw = s.save.mock.calls[0]?.[0] as DrumRaw;
    expect(raw).toMatchObject({ output: 'drum_midi', profile: 'td07' });
    expect(raw.sent.map((x) => x.i)).toEqual(Array.from({ length: 13 }, (_, i) => i));
    expect(s.drum.received).toHaveLength(13);
    expect(raw.hits).toHaveLength(12);
    raw.hits.forEach((h, i) => {
      const middle = (raw.sent[0]?.planned_ms ?? NaN) + (i + 0.5) * CALIBRATION_GAP_MS;
      expect(Math.abs(h.perf_ms - middle - 42)).toBeLessThanOrEqual(3);
    });
    expect(s.steps.at(-1)).toEqual({ kind: 'measuring' });
    expect(s.steps.at(-2)).toMatchObject({ kind: 'round', heard: Array<boolean>(12).fill(true) });
    expect(s.runner.state).toBe('idle');
  });

  it('a tela anda com a rodada: o clique no 1, a batida no 2 e o que chegou', async () => {
    const s = await setup();
    const done = s.start().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(LEAD + 100);
    expect(s.steps.at(-1)).toMatchObject({ kind: 'round', gap: 0, beat: 1 });
    // Em cima do clique não é a batida pedida.
    s.drum.hit(38, 90, now());
    expect(s.steps.at(-1)).toMatchObject({ heard: Array<boolean>(12).fill(false) });
    await vi.advanceTimersByTimeAsync(CALIBRATION_GAP_MS / 2);
    expect(s.steps.at(-1)).toMatchObject({ gap: 0, beat: 2 });
    s.drum.hit(38, 90, now());
    expect(s.steps.at(-1)).toMatchObject({ heard: [true, ...Array<boolean>(11).fill(false)] });
    await vi.advanceTimersByTimeAsync(CALIBRATION_GAP_MS / 2);
    expect(s.steps.at(-1)).toMatchObject({ gap: 1, beat: 1 });
    s.runner.cancel();
    await done;
  });

  it('cancelar para o som e solta a gravação', async () => {
    const s = await setup();
    const done = s.start().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(LEAD + 2000);
    s.runner.cancel();
    expect(await done).toBeInstanceOf(CalibrationCancelled);
    const sent = s.drum.received.length;
    await vi.advanceTimersByTimeAsync(ROUND_MS);
    expect(s.drum.received).toHaveLength(sent);
    expect(s.save).not.toHaveBeenCalled();
    expect(s.runner.state).toBe('idle');
  });

  it('se a bateria cai no meio, para e diz por quê', async () => {
    const s = await setup();
    const done = s.start().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(LEAD + 2000);
    s.drum.drop();
    const error = await done;
    expect(error).toBeInstanceOf(CalibrationInterrupted);
    expect((error as CalibrationInterrupted).reason).toBe('drum_lost');
    expect(s.runner.state).toBe('idle');
  });

  it('a recusa do PC chega inteira, e nada é guardado', async () => {
    const s = await setup();
    const refused = new ApiError(422, 'practice_calibration_few_taps', 'Batidas de menos.');
    s.save.mockRejectedValueOnce(refused);
    const done = s.start().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(LEAD + ROUND_MS + DRUM_TAIL_MS + 100);
    expect(await done).toBe(refused);
  });

  it('sem o PC no ar, nada toca', async () => {
    const s = await setup();
    const down = new ApiError(0, 'network_error', 'Sem conexão com o PC.');
    s.requestPlan.mockRejectedValueOnce(down);
    const done = s.start().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(LEAD + 5000);
    expect(await done).toBe(down);
    expect(s.drum.received).toEqual([]);
  });
});

describe('calibração pelo microfone (#334)', () => {
  const RATE = 48000;
  const DELAY = 550;

  async function setup() {
    const ctx = new FakeAudioContext();
    ctx.sampleRate = RATE;
    let deliver: ((frame0: number, d: Float32Array) => void) | null = null;
    const mic = new MicPort(() => ({
      getUserMedia: () => Promise.resolve(new FakeMediaStream() as unknown as MediaStream),
      record: (_ctx, _stream, onData) => {
        deliver = onData;
        return Promise.resolve(() => {
          deliver = null;
        });
      },
    }));
    const path = new SpeakerCalibrationPath(ctx as unknown as AudioContext, now, mic);
    const requestPlan = vi.fn(() => Promise.resolve(makeCalibrationPlan()));
    const save = vi.fn<(body: RawCalibration) => Promise<Calibration>>(() =>
      Promise.resolve(SAVED),
    );
    const runner = new CalibrationRunner({
      createPath: () => path,
      requestPlan,
      save,
      timer: () => new PageTimer(),
    });
    const steps: CalibrationStep[] = [];
    const done = runner.start({ output: 'speaker' }, (s) => steps.push(s)).catch((e: unknown) => e);
    // A rodada chega antes de o relógio andar.
    await vi.advanceTimersByTimeAsync(0);
    /** O primeiro clique da rodada, no relógio do contexto (ms). */
    const t0 = START_LEAD_MS + path.leadMs;
    /** Anda o relógio do contexto junto com o da página; o microfone entrega o que ouviu. */
    const run = async (ms: number, x?: Float32Array, step = 10) => {
      for (let t = 0; t < ms; t += step) {
        const from = Math.round(ctx.currentTime * RATE);
        ctx.currentTime += step / 1000;
        const to = Math.round(ctx.currentTime * RATE);
        if (x) deliver?.(from, x.subarray(from, to));
        await vi.advanceTimersByTimeAsync(step);
      }
    };
    return { ctx, requestPlan, save, runner, steps, done, t0, run };
  }

  it('ouve o app em silêncio, depois a rodada, e guarda o perfil com o volume do toque', async () => {
    const s = await setup();
    const plan = makeCalibrationPlan();
    const sounds = [...silencePart(), ...plan.sounds].map((x) => ({
      t: s.t0 + x.t_ms,
      kind: soundKind(x),
    }));
    // A pessoa bate 30 ms depois do meio.
    const hits = plan.taps.map((t) => ({ t: s.t0 + t + 30, amp: 0.3 }));
    const duration = s.t0 + ROUND_MS + 2000;
    const x = record({ rate: RATE, delay: DELAY, sounds, hits, duration });
    await s.run(s.t0 - SILENCE_MS + 100, x);
    expect(s.requestPlan).toHaveBeenCalledWith(null, expect.any(AbortSignal) as AbortSignal);
    expect(s.steps.at(-1)).toEqual({ kind: 'silence', n: 1, total: 8 });
    await s.run(SILENCE_MS - 1000, x);
    expect(s.steps.at(-1)).toMatchObject({ kind: 'round', gap: -1, beat: 0 });
    await s.run(ROUND_MS + 2800, x);

    const result = await s.done;
    expect(result).toMatchObject({ calibration: SAVED });
    const { profile } = result as { profile: { latency: number; tap: number | null } };
    expect(Math.abs(profile.latency - DELAY)).toBeLessThanOrEqual(1);
    expect(profile.tap).not.toBeNull();

    // Para o PC vai só a rodada, numerada como ele a mandou.
    const raw = s.save.mock.calls[0]?.[0] as SpeakerRaw;
    expect(raw.output).toBe('speaker');
    expect(raw.played.map((p) => p.i)).toEqual(Array.from({ length: 13 }, (_, i) => i));
    expect(raw.played[0]?.scheduled_ctx_s).toBeCloseTo(s.t0 / 1000);
    expect(raw.hits).toHaveLength(12);
    raw.hits.forEach((h, i) => {
      const late = h.ctx_s * 1000 - s.t0 - (plan.taps[i] ?? NaN);
      expect(Math.abs(late - DELAY - 30)).toBeLessThanOrEqual(4);
      expect(h.mic_delay_ms).toBe(profile.latency);
    });
    expect(s.steps.filter((x) => x.kind === 'round').at(-1)).toMatchObject({
      heard: Array<boolean>(12).fill(true),
    });
    expect(s.ctx.state).toBe('closed');
  });

  it('se o microfone não ouve os cliques, para antes da rodada', async () => {
    const s = await setup();
    await s.run(s.t0 + 500);
    expect(await s.done).toBeInstanceOf(MicCalibrationError);
    expect(s.save).not.toHaveBeenCalled();
    expect(s.ctx.state).toBe('closed');
  });
});
