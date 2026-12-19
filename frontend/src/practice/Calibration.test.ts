import { FakeAudioContext } from '../test/audio';
import { Calibration, CalibrationCancelled, type CalibrationProgress } from './Calibration';
import { CALIB_BPM, CALIB_CLIQUES, CALIB_CONTAGEM, ErroCalibracao } from './ports/calibracao';
import { MEDE_MICROFONE, planoDoMicrofone } from './ports/mic';
import { PortaMidi } from './ports/midi';
import type { PortaDeEntrada } from './ports/types';
import type { AgendaDeSom } from './types';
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
  const port = new PortaMidi(() => ({
    requestMIDIAccess: () => Promise.resolve(access as unknown as MIDIAccess),
    agora: () => ctx.currentTime * 1000 + 500,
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
const total = CALIB_CONTAGEM + CALIB_CLIQUES;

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
    port.abrir();
    await vi.advanceTimersByTimeAsync(0);
    const done = calibration.start(port, (p) => progress.push(p));
    expect(ctx.state).toBe('running');
    const starts = ctx.bursts.map((b) => b.startedAt ?? NaN);
    expect(starts).toHaveLength(total);
    const t0 = starts[0] ?? 0;
    expect(starts[1]).toBeCloseTo(t0 + beatS);

    // A pessoa bate 25 ms depois de cada clique medido (no relógio de performance.now()).
    const hits = starts.slice(CALIB_CONTAGEM).map((s) => s * 1000 + 500 + 25);
    run((total + 1) * beatS, 0.02, (now) => {
      while (hits.length && (hits[0] ?? 0) <= now * 1000 + 500) {
        input.hit(38, 100, hits.shift() ?? 0);
      }
    });
    const lat = await done;
    expect(lat).toMatchObject({ ms: 25, batidas: CALIB_CLIQUES, cliques: CALIB_CLIQUES });
    expect(progress[0]).toEqual({ phase: 'count', n: 1, total: CALIB_CONTAGEM });
    expect(progress.at(-1)).toEqual({ phase: 'measure', n: CALIB_CLIQUES, total: CALIB_CLIQUES });
    expect(ctx.state).toBe('closed');
    expect(calibration.running).toBe(false);
  });

  it('sem batidas, rejeita com quantas casaram', async () => {
    const { port, calibration, run } = setup();
    const done = calibration.start(port).catch((e: unknown) => e);
    run((total + 1) * beatS);
    const err = await done;
    expect(err).toBeInstanceOf(ErroCalibracao);
    expect(err).toMatchObject({ encontradas: 0, cliques: CALIB_CLIQUES });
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
    let medida: AgendaDeSom | null = null;
    const porta: PortaDeEntrada = {
      id: 'microfone',
      mede: MEDE_MICROFONE,
      latencia: null,
      planoDeCalibracao: planoDoMicrofone,
      iniciar: () => Promise.resolve(),
      parar: vi.fn(),
      aoBater: () => () => undefined,
      calibrar: (agenda) => {
        medida = agenda;
        return Promise.resolve({ ms: 550, variacao: 0.3 });
      },
    };
    const done = calibration.start(porta, (p) => progress.push(p));
    const plano = planoDoMicrofone();
    expect(ctx.bursts).toHaveLength(plano.passos.length);
    const t0 = ctx.bursts[0]?.startedAt ?? 0;
    expect(t0).toBeCloseTo(plano.folgaS);
    run(plano.folgaS + 16 * 0.75 + plano.caudaS + 0.1);
    // Com a saída que o contexto declarava (os 10 ms de base do falso), para notar a troca.
    await expect(done).resolves.toEqual({ ms: 550, variacao: 0.3, saidaMs: 10 });
    // A porta recebe tudo o que tocou: os cliques e os sons do rudimento.
    expect((medida as AgendaDeSom | null)?.sons.map((s) => s.tipo)).toContain('acento');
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
      iniciar: () => Promise.resolve(),
      parar: () => undefined,
      calibrar: () => new Promise<never>(() => undefined),
    } as unknown as PortaDeEntrada;
    const quando: { p: CalibrationProgress; t: number }[] = [];
    const done = calibration.start(port, (p) => quando.push({ p, t: ctx.currentTime }));
    done.catch(() => undefined);
    for (let t = 0; t < 0.15 + (CALIB_CONTAGEM + 1) * beatS + 0.4; t += 0.02) {
      ctx.currentTime += 0.02;
      vi.advanceTimersByTime(20);
    }
    const primeiroMedido = quando.find((q) => q.p.phase === 'measure');
    expect(primeiroMedido).toBeDefined();
    // O primeiro clique medido é agendado em 0,15 + 4 tempos e sai 300 ms depois.
    expect(primeiroMedido?.t ?? 0).toBeGreaterThanOrEqual(
      0.15 + CALIB_CONTAGEM * beatS + 0.3 - 1e-6,
    );
    calibration.cancel();
  });
});
