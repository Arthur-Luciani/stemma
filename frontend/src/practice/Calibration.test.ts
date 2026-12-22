import { FakeAudioContext } from '../test/audio';
import { Calibration, CalibrationCancelled, type CalibrationProgress } from './Calibration';
import { CALIB_BPM, CALIB_CLICKS, CALIB_COUNT_IN, CalibrationError } from './ports/calibration';
import { MIC_MEASURES, micPlan } from './ports/mic';
import { MidiPort } from './ports/midi';
import type { InputPort } from './ports/types';
import type { SoundSchedule } from './types';
import { FakeMidiAccess, FakeMidiInput } from '../test/midi';

/** O contexto falso com o som do instante c saindo em c·1000 + 500 ms de performance.now(). */
function setup() {
  const ctx = Object.assign(new FakeAudioContext(), {
    getOutputTimestamp(this: FakeAudioContext) {
      return {
        contextTime: this.currentTime || 0.001,
        performanceTime: (this.currentTime || 0.001) * 1000 + 500,
      };
    },
  });
  const input = new FakeMidiInput();
  const access = new FakeMidiAccess([input]);
  const port = new MidiPort(() => ({
    requestMIDIAccess: () => Promise.resolve(access as unknown as MIDIAccess),
    now: () => ctx.currentTime * 1000 + 500,
  }));
  const calibration = new Calibration({
    createContext: () => ctx as unknown as AudioContext,
    now: () => ctx.currentTime * 1000 + 500,
  });
  const progress: CalibrationProgress[] = [];
  const run = (seconds: number, step = 0.02, onStep?: (t: number) => void) => {
    for (let t = 0; t < seconds - 1e-9; t += step) {
      ctx.currentTime += step;
      onStep?.(ctx.currentTime);
      vi.advanceTimersByTime(step * 1000);
    }
  };
  return { ctx, input, port, calibration, progress, run };
}

const beatS = 60 / CALIB_BPM;
const total = CALIB_COUNT_IN + CALIB_CLICKS;

describe('calibração da entrada (#294)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('toca a contagem e os cliques, mede o atraso das batidas e fecha o contexto', async () => {
    const { ctx, input, port, calibration, progress, run } = setup();
    // A bateria já conectada (o MIDI liberado antes de calibrar).
    port.open();
    await vi.advanceTimersByTimeAsync(0);
    const done = calibration.start(port, (p) => progress.push(p));
    expect(ctx.state).toBe('running');
    const starts = ctx.bursts.map((b) => b.startedAt ?? NaN);
    expect(starts).toHaveLength(total);
    const t0 = starts[0] ?? 0;
    expect(starts[1]).toBeCloseTo(t0 + beatS);

    // A pessoa bate 25 ms depois de cada clique medido (no relógio de performance.now()).
    const hits = starts.slice(CALIB_COUNT_IN).map((s) => s * 1000 + 500 + 25);
    run((total + 1) * beatS, 0.02, (now) => {
      while (hits.length && (hits[0] ?? 0) <= now * 1000 + 500) {
        input.hit(38, 100, hits.shift() ?? 0);
      }
    });
    const lat = await done;
    expect(lat).toMatchObject({ ms: 25, hits: CALIB_CLICKS, clicks: CALIB_CLICKS });
    expect(progress[0]).toEqual({ phase: 'count', n: 1, total: CALIB_COUNT_IN });
    expect(progress.at(-1)).toEqual({ phase: 'measure', n: CALIB_CLICKS, total: CALIB_CLICKS });
    expect(ctx.state).toBe('closed');
    expect(calibration.running).toBe(false);
  });

  it('sem batidas, rejeita com quantas casaram', async () => {
    const { port, calibration, run } = setup();
    const done = calibration.start(port).catch((e: unknown) => e);
    run((total + 1) * beatS);
    const err = await done;
    expect(err).toBeInstanceOf(CalibrationError);
    expect(err).toMatchObject({ found: 0, clicks: CALIB_CLICKS });
  });

  it('cancelar para os cliques e fecha o contexto', async () => {
    const { ctx, port, calibration, run } = setup();
    const done = calibration.start(port).catch((e: unknown) => e);
    run(1);
    calibration.cancel();
    expect(await done).toBeInstanceOf(CalibrationCancelled);
    expect(ctx.state).toBe('closed');
    expect(ctx.bursts.every((b) => b.stopped)).toBe(true);
  });

  it('com o plano da porta (o microfone): silêncio com o som do rudimento, depois bater junto', async () => {
    const { ctx, calibration, progress, run } = setup();
    let measured: SoundSchedule | null = null;
    const port: InputPort = {
      id: 'microphone',
      measures: MIC_MEASURES,
      latency: null,
      calibrationPlan: micPlan,
      start: () => Promise.resolve(),
      stop: vi.fn(),
      onHit: () => () => undefined,
      calibrate: (soundSchedule) => {
        measured = soundSchedule;
        return Promise.resolve({ ms: 550, spread: 0.3 });
      },
    };
    const done = calibration.start(port, (p) => progress.push(p));
    const plan = micPlan();
    expect(ctx.bursts).toHaveLength(plan.steps.length);
    const t0 = ctx.bursts[0]?.startedAt ?? 0;
    expect(t0).toBeCloseTo(plan.leadS);
    run(plan.leadS + 16 * 0.75 + plan.tailS + 0.1);
    // Com a saída que o contexto declarava (os 10 ms de base do falso), para notar a troca.
    await expect(done).resolves.toEqual({ ms: 550, spread: 0.3, outputMs: 10 });
    // A porta recebe tudo o que tocou: os cliques e os sons do rudimento.
    expect((measured as SoundSchedule | null)?.sounds.map((s) => s.kind)).toContain('accent');
    expect(progress[0]).toEqual({ phase: 'listen', n: 1, total: 8 });
    expect(progress).toContainEqual({ phase: 'tap', n: 1, total: 8 });
    expect(progress.at(-1)).toEqual({ phase: 'tap', n: 8, total: 8 });
  });

  it('o tempo da vez segue o som que sai do alto-falante, não o agendado', () => {
    const ctx = Object.assign(new FakeAudioContext(), {
      // O som sai 300 ms depois de entregue.
      getOutputTimestamp(this: FakeAudioContext) {
        return {
          contextTime: Math.max(0.001, this.currentTime - 0.3),
          performanceTime: this.currentTime * 1000 + 500,
        };
      },
    });
    const calibration = new Calibration({
      createContext: () => ctx as unknown as AudioContext,
      now: () => ctx.currentTime * 1000 + 500,
    });
    const port = {
      start: () => Promise.resolve(),
      stop: () => undefined,
      calibrate: () => new Promise<never>(() => undefined),
    } as unknown as InputPort;
    const steps: { p: CalibrationProgress; t: number }[] = [];
    const done = calibration.start(port, (p) => steps.push({ p, t: ctx.currentTime }));
    done.catch(() => undefined);
    for (let t = 0; t < 0.15 + (CALIB_COUNT_IN + 1) * beatS + 0.4; t += 0.02) {
      ctx.currentTime += 0.02;
      vi.advanceTimersByTime(20);
    }
    const firstMeasured = steps.find((q) => q.p.phase === 'measure');
    expect(firstMeasured).toBeDefined();
    // O primeiro clique medido é agendado em 0,15 + 4 tempos e sai 300 ms depois.
    expect(firstMeasured?.t ?? 0).toBeGreaterThanOrEqual(
      0.15 + CALIB_COUNT_IN * beatS + 0.3 - 1e-6,
    );
    calibration.cancel();
  });
});
