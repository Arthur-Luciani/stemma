import { ApiError } from '../api/client';
import type { PracticePlan, PracticePlanRequest, RawAttempt } from '../api/types';
import { FakeAudioContext } from '../test/audio';
import { FakeMediaStream } from '../test/mic';
import { record } from '../test/micSim';
import { FakeDrum } from '../test/midi';
import { makePlan, rudimentByNumber } from '../test/practicePlan';
import { DRUM_TAIL_MS, DrumPath, SpeakerPath } from './attemptPaths';
import {
  AttemptRunner,
  PLAN_TIMEOUT_MS,
  type AttemptEnd,
  type AttemptPhase,
  type AttemptRequest,
} from './AttemptRunner';
import { MidiConnection } from './MidiConnection';
import { micPlan, MicPort } from './ports/mic';
import { analyzeCalibration } from './ports/micDetector';
import { START_LEAD_MS } from './SoundScheduler';
import { soundKind } from './SpeakerOutput';
import { PageTimer } from './wakeTimer';

type DrumRaw = Extract<RawAttempt, { output: 'drum_midi' }>;
type SpeakerRaw = Extract<RawAttempt, { output: 'speaker' }>;

const PARADIDDLE = rudimentByNumber(16);
const BASE = { rudiment: PARADIDDLE, bpm: 60, bars: 2, click: true };
const DRUM: AttemptRequest = { ...BASE, output: 'drum_midi', profile: 'td07' };
const SPEAKER: AttemptRequest = { ...BASE, output: 'speaker' };
/** Do toque em Tocar ao primeiro tempo, a 60 BPM. */
const LEAD_IN = START_LEAD_MS + 4000;

/** O PC de mentira: monta a sequência, ou falha. */
function fakePlans() {
  const asked: PracticePlanRequest[] = [];
  const request = vi.fn((body: PracticePlanRequest): Promise<PracticePlan> => {
    asked.push(body);
    return Promise.resolve(
      makePlan(rudimentByNumber(body.rudiment), body.bpm, body.bars, {
        drum: body.output === 'drum_midi',
      }),
    );
  });
  return { asked, request };
}

function follow(runner: AttemptRunner) {
  const phases: AttemptPhase[] = [];
  const ends: AttemptEnd[] = [];
  const states: string[] = [];
  runner.on('phase', (p) => phases.push(p));
  runner.on('end', (e) => ends.push(e));
  runner.on('state', (s) => states.push(s));
  return { phases, ends, states };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('tentativa pela bateria (#333)', () => {
  async function setup(plans = fakePlans()) {
    const drum = new FakeDrum();
    const now = () => performance.now();
    const connection = new MidiConnection(() => ({ bluetooth: drum.bluetooth, now }));
    await connection.connect();
    const createContext = vi.fn();
    vi.stubGlobal('AudioContext', createContext);
    const runner = new AttemptRunner({
      createPath: (o, onLost) =>
        new DrumPath(o.output === 'drum_midi' ? o.profile : '', onLost, now, connection),
      requestPlan: plans.request,
      timer: () => new PageTimer(),
    });
    return { drum, connection, runner, plans, createContext, ...follow(runner) };
  }
  const drumRaw = (end: AttemptEnd | undefined) => end?.raw as DrumRaw;

  it('toca a sequência do PC pela bateria e entrega o bruto, sem abrir o áudio', async () => {
    const s = await setup();
    await s.runner.start(DRUM);
    expect(s.plans.asked).toEqual([
      { rudiment: 16, bpm: 60, bars: 2, output: 'drum_midi', profile: 'td07' },
    ]);
    expect(s.runner.phase).toBe('counting');
    await vi.advanceTimersByTimeAsync(LEAD_IN + 100);
    expect(s.runner.phase).toBe('playing');
    s.drum.hit(38, 110, performance.now() - 0.5);
    await vi.advanceTimersByTimeAsync(8000 + DRUM_TAIL_MS + 100);

    expect(s.phases).toEqual(['preparing', 'counting', 'playing', 'finishing', 'idle']);
    expect(s.states).toEqual(['playing', 'idle']);
    expect(s.ends).toHaveLength(1);
    const raw = drumRaw(s.ends[0]);
    const plan = makePlan(PARADIDDLE, 60, 2, { drum: true });
    expect(raw).toMatchObject({
      plan_id: plan.plan_id,
      input: 'midi',
      output: 'drum_midi',
      profile: 'td07',
      played_ms: 8000,
    });
    // Cada som do plano saiu, na ordem, com os bytes dele.
    expect(raw.sent.map((x) => x.i)).toEqual(plan.sounds.map((_, i) => i));
    expect(s.drum.received).toHaveLength(plan.sounds.length);
    for (const sent of raw.sent) {
      expect(sent.planned_ms).toBeCloseTo(raw.t0_perf_ms + (plan.sounds[sent.i]?.t_ms ?? NaN), 6);
      expect(sent.called_ms - sent.planned_ms).toBeGreaterThanOrEqual(-1e-6);
      expect(sent.called_ms - sent.planned_ms).toBeLessThanOrEqual(1);
      expect(sent.done_ms).toBeGreaterThanOrEqual(sent.called_ms);
    }
    // A batida vai em bytes, com a hora em que chegou.
    expect(raw.hits).toMatchObject([{ midi: '99 26 6E' }]);
    expect((raw.hits[0]?.perf_ms ?? 0) - raw.t0_perf_ms).toBeCloseTo(99.5, 0);
    expect(raw).not.toHaveProperty('calibration_id');
    expect(s.createContext).not.toHaveBeenCalled();
  });

  it('grava um pouco além do fim, para a última batida chegar', async () => {
    const s = await setup();
    await s.runner.start(DRUM);
    await vi.advanceTimersByTimeAsync(LEAD_IN + 8000 + 60);
    expect(s.runner.phase).toBe('finishing');
    expect(s.ends).toEqual([]);
    s.drum.hit(38, 90, performance.now());
    await vi.advanceTimersByTimeAsync(DRUM_TAIL_MS);
    expect(drumRaw(s.ends[0]).hits).toHaveLength(1);
    // Depois disso, nada entra.
    s.drum.hit(38, 90, performance.now());
    expect(drumRaw(s.ends[0]).hits).toHaveLength(1);
  });

  it('Parar e ver para o som na hora e diz quanto se tocou', async () => {
    const s = await setup();
    await s.runner.start(DRUM);
    await vi.advanceTimersByTimeAsync(LEAD_IN + 5500);
    s.runner.stop();
    const sent = s.drum.received.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.drum.received).toHaveLength(sent);
    expect(drumRaw(s.ends[0]).played_ms).toBeCloseTo(5500, -1);
    expect(s.runner.phase).toBe('idle');
  });

  it('com menos de 8 notas não há o que mandar', async () => {
    const s = await setup();
    await s.runner.start(DRUM);
    await vi.advanceTimersByTimeAsync(LEAD_IN + 1500);
    s.runner.stop();
    expect(s.ends).toEqual([{ raw: null }]);
  });

  it('com o Clique desligado só o rudimento toca, e ele pode voltar no meio', async () => {
    const s = await setup();
    await s.runner.start({ ...DRUM, click: false });
    await vi.advanceTimersByTimeAsync(LEAD_IN + 3900);
    expect(s.drum.received.every(([, note]) => note === 0x34)).toBe(true);
    s.runner.setClick(true);
    await vi.advanceTimersByTimeAsync(4100 + DRUM_TAIL_MS + 100);
    const plan = makePlan(PARADIDDLE, 60, 2, { drum: true });
    const clicks = drumRaw(s.ends[0])
      .sent.map((x) => plan.sounds[x.i])
      .filter((x) => x?.kind === 'click');
    expect(clicks.map((x) => x?.t_ms)).toEqual([4000, 5000, 6000, 7000]);
  });

  it('cancelar na contagem para tudo, sem entregar nada', async () => {
    const s = await setup();
    await s.runner.start(DRUM);
    await vi.advanceTimersByTimeAsync(1000);
    s.runner.stop();
    const sent = s.drum.received.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(s.drum.received).toHaveLength(sent);
    expect(s.ends).toEqual([]);
    expect(s.phases).toEqual(['preparing', 'counting', 'idle']);
  });

  it('se a bateria cai tocando, a tentativa acaba ali, com o que já foi tocado', async () => {
    const s = await setup();
    await s.runner.start(DRUM);
    await vi.advanceTimersByTimeAsync(LEAD_IN + 3000);
    s.drum.hit(38, 90, performance.now());
    s.drum.drop();
    await vi.advanceTimersByTimeAsync(DRUM_TAIL_MS + 10);
    expect(drumRaw(s.ends[0]).played_ms).toBeCloseTo(3000, -1);
    expect(drumRaw(s.ends[0]).hits).toHaveLength(1);
  });

  it('se ela cai na contagem, só cancela', async () => {
    const s = await setup();
    await s.runner.start(DRUM);
    await vi.advanceTimersByTimeAsync(1000);
    s.drum.drop();
    expect(s.runner.phase).toBe('idle');
    expect(s.ends).toEqual([]);
  });

  it('sem o PC no ar a tentativa não começa, e nada toca', async () => {
    const down = new ApiError(0, 'network_error', 'Sem conexão com o PC.');
    const plans = { asked: [], request: vi.fn(() => Promise.reject(down)) };
    const s = await setup(plans);
    await expect(s.runner.start(DRUM)).rejects.toBe(down);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(s.phases).toEqual(['preparing', 'idle']);
    expect(s.drum.received).toEqual([]);
    expect(s.ends).toEqual([]);
  });

  /** Um PC que não responde: só o sinal tira a tentativa da espera. */
  const silentPc = () => ({
    asked: [],
    request: vi.fn(
      (_: PracticePlanRequest, signal?: AbortSignal) =>
        new Promise<PracticePlan>((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(signal.reason as Error);
          });
        }),
    ),
  });

  it('desiste do PC que não responde', async () => {
    const s = await setup(silentPc());
    const started = s.runner.start(DRUM).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(PLAN_TIMEOUT_MS);
    expect(await started).toMatchObject({ name: 'TimeoutError' });
    expect(s.runner.phase).toBe('idle');
  });

  it('cancelar enquanto espera o PC não é erro', async () => {
    const s = await setup(silentPc());
    const started = s.runner.start(DRUM);
    s.runner.stop();
    await expect(started).resolves.toBeUndefined();
    expect(s.runner.phase).toBe('idle');
  });
});

describe('tentativa pelo alto-falante, com o pad (#333)', () => {
  const RATE = 48000;
  const DELAY = 300;
  /** A calibração do microfone neste "celular", feita uma vez, com áudio sintético. */
  const PROFILE = (() => {
    const calibration = micPlan();
    const beat = 60000 / calibration.bpm;
    const sounds = calibration.steps.map((p) => ({ t: 600 + p.beat * beat, kind: p.kind }));
    const hits = sounds.filter((x) => x.t >= 600 + 8 * beat).map((x) => ({ t: x.t, amp: 0.3 }));
    const x = record({ rate: RATE, delay: DELAY, sounds, hits, duration: 14_000 });
    return analyzeCalibration(x, 0, RATE, sounds).profile;
  })();

  function setup() {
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
    mic.setProfile(PROFILE);
    const now = () => performance.now();
    const runner = new AttemptRunner({
      createPath: () => new SpeakerPath(ctx as unknown as AudioContext, now, mic),
      requestPlan: fakePlans().request,
      timer: () => new PageTimer(),
    });
    /** Anda o relógio do contexto junto com o da página. */
    const run = async (ms: number, step = 10) => {
      for (let t = 0; t < ms; t += step) {
        ctx.currentTime += step / 1000;
        await vi.advanceTimersByTimeAsync(step);
      }
    };
    /** O microfone entrega o que gravou desde o começo do contexto. */
    const hear = (x: Float32Array) => {
      for (let i = 0; i < x.length; i += 1024) deliver?.(i, x.subarray(i, i + 1024));
    };
    return { ctx, mic, runner, run, hear, ...follow(runner) };
  }
  const speakerRaw = (end: AttemptEnd | undefined) => end?.raw as SpeakerRaw;

  it('toca pelo alto-falante e entrega as batidas do microfone com os relógios', async () => {
    const s = setup();
    await s.runner.start({ ...SPEAKER, bars: 1 });
    await s.run(LEAD_IN + 4000 + 50);
    expect(s.runner.phase).toBe('finishing');
    // O áudio fica aberto enquanto o som das últimas batidas ainda chega.
    expect(s.ctx.state).not.toBe('closed');

    const plan = makePlan(PARADIDDLE, 60, 1);
    const sounds = plan.sounds.map((x) => ({ t: LEAD_IN + x.t_ms, kind: soundKind(x) }));
    const hits = plan.notes.map((n) => ({ t: LEAD_IN + n.t_ms + 5, amp: 0.5 }));
    s.hear(record({ rate: RATE, delay: DELAY, sounds, hits, duration: LEAD_IN + 4000 + 1000 }));
    await vi.advanceTimersByTimeAsync(10);

    const raw = speakerRaw(s.ends[0]);
    expect(raw).toMatchObject({
      plan_id: plan.plan_id,
      input: 'microphone',
      output: 'speaker',
      played_ms: 4000,
      tap_db: PROFILE.tap,
    });
    const t0 = raw.t0.ctx_s;
    expect(t0).toBeCloseTo(LEAD_IN / 1000);
    expect(raw.played.map((p) => p.i)).toEqual(plan.sounds.map((_, i) => i));
    for (const p of raw.played) {
      expect(p.scheduled_ctx_s).toBeCloseTo(t0 + (plan.sounds[p.i]?.t_ms ?? NaN) / 1000);
    }
    expect(raw.clock.length).toBeGreaterThan(35);
    // As batidas com o atraso do microfone ainda dentro, medido nos cliques da contagem.
    expect(raw.hits).toHaveLength(16);
    raw.hits.forEach((h, k) => {
      expect(Math.abs((h.mic_delay_ms ?? 0) - DELAY)).toBeLessThanOrEqual(2);
      const struck = (h.ctx_s - t0) * 1000 - (h.mic_delay_ms ?? 0);
      expect(Math.abs(struck - k * 250 - 5)).toBeLessThanOrEqual(4);
    });
    await vi.advanceTimersByTimeAsync(300);
    expect(s.ctx.state).toBe('closed');
  });

  it('a folha anda pelo som que sai, e o tocado conta até o que se ouviu', async () => {
    const s = setup();
    // O celular declara 300 ms do contexto ao alto-falante (com os 10 ms de base do falso).
    Object.assign(s.ctx, { outputLatency: 0.29 });
    await s.runner.start(SPEAKER);
    await s.run(LEAD_IN + 250);
    expect(s.runner.phase).toBe('counting');
    expect(s.runner.view.countBeat).toBe(3);
    await s.run(60);
    expect(s.runner.view.slot).toBe(0);
    await s.run(3000);
    s.runner.stop();
    await vi.advanceTimersByTimeAsync(3000);
    expect(speakerRaw(s.ends[0]).played_ms).toBeCloseTo(3010, -2);
  });

  it('parar corta o que ainda ia soar e fecha o áudio', async () => {
    const s = setup();
    await s.runner.start(SPEAKER);
    await s.run(LEAD_IN + 3100);
    s.runner.stop();
    const cut = s.ctx.bursts.filter((b) => b.stopped).map((b) => b.startedAt ?? 0);
    expect(cut.length).toBeGreaterThan(0);
    expect(Math.min(...cut)).toBeGreaterThan(s.ctx.currentTime);
    // Sem áudio do microfone, a espera das últimas batidas tem limite.
    await vi.advanceTimersByTimeAsync(3000);
    expect(s.ends).toHaveLength(1);
    expect(s.ctx.state).toBe('closed');
  });

  it('tocar de novo enquanto espera as últimas batidas descarta a anterior', async () => {
    const s = setup();
    await s.runner.start({ ...SPEAKER, bars: 1 });
    await s.run(LEAD_IN + 4050);
    expect(s.runner.phase).toBe('finishing');
    await s.runner.start({ ...SPEAKER, bars: 1 });
    expect(s.runner.phase).toBe('counting');
    await vi.advanceTimersByTimeAsync(100);
    expect(s.ends).toEqual([]);
    s.runner.cancel();
  });
});
