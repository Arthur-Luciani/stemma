import type { Rudiment } from '../api/types';
import { FakeAudioContext, type FakeBufferSource } from '../test/audio';
import { makeRudiments } from '../test/fixtures';
import { AttemptEngine, START_LEAD_S, type AttemptEnd, type AttemptPhase } from './AttemptEngine';
import { MIDI_MEASURES } from './ports/midi';
import type { InputPort } from './ports/types';
import type { SoundSchedule, Hit } from './types';

const rud = (n: number): Rudiment => {
  const r = makeRudiments().find((x) => x.n === n);
  if (!r) throw new Error(`rudimento ${String(n)}`);
  return r;
};

function setup(port?: InputPort) {
  const ctx = new FakeAudioContext();
  const engine = new AttemptEngine({
    createContext: () => ctx as unknown as AudioContext,
    portFor: () => port,
  });
  const phases: AttemptPhase[] = [];
  const ends: AttemptEnd[] = [];
  engine.on('phase', (p) => phases.push(p));
  engine.on('end', (e) => ends.push(e));
  /** Anda o relógio do contexto e deixa os timers rodarem. */
  const run = (seconds: number, step = 0.01) => {
    for (let t = 0; t < seconds - 1e-9; t += step) {
      ctx.currentTime += step;
      vi.advanceTimersByTime(step * 1000);
    }
  };
  const live = () => ctx.bursts.filter((b: FakeBufferSource) => !b.stopped);
  return { ctx, engine, phases, ends, run, live };
}

const PARADIDDLE = 16;

describe('motor da tentativa (#293)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('toca a contagem, o clique e o som do rudimento nos instantes esperados', () => {
    const { ctx, engine, run, phases } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 1, input: 'midi', click: true });
    expect(ctx.state).toBe('running');
    expect(engine.phase).toBe('counting');
    run(START_LEAD_S + 4 + 4.1);
    const t0 = START_LEAD_S + 4;
    const sounds = engine.soundSchedule.sounds;
    // Depois do fim a agenda é da tentativa que acabou: vazia.
    expect(sounds).toEqual([]);
    const starts = ctx.bursts.map((b) => b.startedAt ?? NaN).sort((a, b) => a - b);
    // 4 cliques da contagem + 16 notas no preparo + 4 cliques + 16 notas.
    expect(starts).toHaveLength(40);
    const countIn = starts.slice(0, 20);
    expect(countIn.every((t) => t < t0 - 1e-6)).toBe(true);
    // O preparo começa no primeiro clique da contagem, com o rudimento junto.
    expect(countIn[0]).toBeCloseTo(START_LEAD_S);
    expect(countIn[1]).toBeCloseTo(START_LEAD_S);
    expect(countIn[2]).toBeCloseTo(START_LEAD_S + 0.25);
    // O primeiro tempo: o clique forte e a primeira nota juntos.
    expect(starts[20]).toBeCloseTo(t0);
    expect(starts[21]).toBeCloseTo(t0);
    expect(starts[22]).toBeCloseTo(t0 + 0.25);
    expect(phases).toEqual(['counting', 'playing', 'idle']);
    // O contexto fecha um pouco depois, para o último som não ser cortado.
    expect(ctx.state).toBe('running');
    vi.advanceTimersByTime(300);
    expect(ctx.state).toBe('closed');
  });

  it('a agenda única guarda, em ms do relógio, tudo o que foi agendado', () => {
    const { engine, run } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 120, bars: 2, input: 'midi', click: true });
    run(START_LEAD_S + 2 + 0.3);
    const sounds = engine.soundSchedule.sounds;
    const t0 = (START_LEAD_S + 2) * 1000;
    expect(sounds.filter((s) => s.kind === 'strongClick').map((s) => s.t)).toEqual([
      expect.closeTo(START_LEAD_S * 1000, 6),
      expect.closeTo(t0, 6),
    ]);
    expect(sounds.some((s) => s.kind === 'accent' && Math.abs(s.t - t0) < 1e-6)).toBe(true);
  });

  it('desligar o Clique corta os cliques agendados; o som do rudimento continua', () => {
    const { engine, run, live, ctx } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'midi', click: true });
    run(START_LEAD_S + 4.95);
    engine.setClick(false);
    const before = ctx.bursts.length;
    run(2);
    const after = ctx.bursts.slice(before);
    expect(after.length).toBeGreaterThan(0);
    expect(
      engine.soundSchedule.sounds.slice(-after.length).every((s) => !s.kind.startsWith('click')),
    ).toBe(true);
    expect(live().length).toBeGreaterThan(0);
  });

  it('a duração fecha no fim do último compasso e monta a tentativa', () => {
    const { engine, run, ends } = setup();
    engine.start({
      rudiment: rud(PARADIDDLE),
      bpm: 120,
      bars: 4,
      input: 'microphone',
      click: true,
    });
    run(START_LEAD_S + 2 + 7.9);
    expect(engine.phase).toBe('playing');
    engine.record({ t: (START_LEAD_S + 2.5) * 1000, force: 0.8, source: 'microphone' });
    run(0.2);
    expect(engine.phase).toBe('idle');
    const [end] = ends;
    expect(end?.stopped).toBe(false);
    expect(end?.attempt).toMatchObject({
      rudiment: PARADIDDLE,
      bpm: 120,
      input: 'microphone',
      requestedBars: 4,
      playedBars: 4,
      playedMs: 8000,
      t0: expect.closeTo((START_LEAD_S + 2) * 1000, 6) as number,
    });
    expect(end?.attempt?.hits).toHaveLength(1);
    expect(end?.attempt?.latency).toBeUndefined();
  });

  it('Parar e ver guarda os compassos começados e o total previsto', () => {
    const { engine, run } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 8, input: 'midi', click: true });
    run(START_LEAD_S + 4 + 5.5);
    const end = engine.stop();
    expect(end?.stopped).toBe(true);
    expect(end?.playedBars).toBe(2);
    expect(end?.requestedBars).toBe(8);
    expect(end?.attempt?.playedMs).toBeCloseTo(5500, 0);
    expect(engine.phase).toBe('idle');
  });

  it('com menos de 8 notas não há tentativa', () => {
    const { engine, run } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 4, input: 'midi', click: true });
    run(START_LEAD_S + 4 + 1.5);
    const end = engine.stop();
    expect(end?.notes).toBe(7);
    expect(end?.attempt).toBeNull();
  });

  it('parar na contagem só cancela, e o contexto fecha', () => {
    const { engine, run, ctx, ends } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 4, input: 'midi', click: true });
    run(1);
    expect(engine.stop()).toBeNull();
    expect(ends).toEqual([]);
    expect(ctx.state).toBe('closed');
    expect(engine.phase).toBe('idle');
  });

  it('a tela fica acesa (state) da contagem ao fim', () => {
    const { engine, run } = setup();
    const states: string[] = [];
    engine.on('state', (s) => states.push(s));
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 120, bars: 1, input: 'midi', click: true });
    expect(engine.state).toBe('playing');
    run(START_LEAD_S + 2 + 2.1);
    expect(states).toEqual(['playing', 'idle']);
  });

  it('toca o rudimento no compasso da contagem, marcado como preparo, mesmo sem o Clique', () => {
    const { engine, run } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 1, input: 'midi', click: false });
    run(START_LEAD_S + 3.7);
    expect(engine.phase).toBe('counting');
    const sounds = engine.soundSchedule.sounds;
    expect(sounds.length).toBeGreaterThan(0);
    // Sem o Clique a contagem fica muda, mas o rudimento soa; tudo antes do primeiro tempo é preparo.
    expect(sounds.every((s) => !s.kind.startsWith('click') && s.countIn === true)).toBe(true);
    expect(sounds[0]?.kind).toBe('accent');
    expect(sounds[0]?.t).toBeCloseTo(START_LEAD_S * 1000, 6);
    run(0.4);
    const later = engine.soundSchedule.sounds.filter(
      (s) => s.t >= (START_LEAD_S + 4) * 1000 - 1e-6,
    );
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((s) => s.countIn === undefined)).toBe(true);
  });

  it('a vista anda pelo que sai no alto-falante, não pelo que foi agendado', () => {
    const { ctx, engine, run, phases } = setup();
    // O celular declara 150 ms do contexto ao alto-falante (com os 10 ms de base do falso).
    (ctx as unknown as { outputLatency: number }).outputLatency = 0.14;
    const slots: number[] = [];
    engine.on('view', (v) => {
      if (v.slot >= 0) slots.push(v.slot);
    });
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 1, input: 'midi', click: true });
    const t0 = START_LEAD_S + 4;
    run(t0 + 0.1);
    // O primeiro tempo já foi agendado, mas ainda não saiu: a contagem segue no 4.
    expect(engine.phase).toBe('counting');
    expect(engine.view.countBeat).toBe(3);
    run(0.07);
    expect(engine.phase).toBe('playing');
    expect(slots).toEqual([0]);
    // Cada casa acende 150 ms depois do instante agendado (a segunda, em t0 + 0,25 s).
    run(0.21);
    expect(slots).toEqual([0]);
    run(0.04);
    expect(slots).toEqual([0, 1]);
    // O fim espera o último som sair.
    run(3.7);
    expect(phases.at(-1)).toBe('playing');
    run(0.05);
    expect(phases.at(-1)).toBe('idle');
  });

  it('com o par de getOutputTimestamp, a vista segue o instante que sai agora', () => {
    let perf = 1000;
    const ctx = new FakeAudioContext();
    const fake = ctx as unknown as AudioContext;
    // O som do instante `currentTime − 0,2 s` sai agora.
    fake.getOutputTimestamp = () => ({
      contextTime: Math.max(0, ctx.currentTime - 0.2),
      performanceTime: perf,
    });
    const engine = new AttemptEngine({
      createContext: () => fake,
      portFor: () => undefined,
      now: () => perf,
    });
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 1, input: 'midi', click: true });
    const t0 = START_LEAD_S + 4;
    for (let t = 0; t < t0 + 0.15; t += 0.01) {
      ctx.currentTime += 0.01;
      perf += 10;
      vi.advanceTimersByTime(10);
    }
    expect(engine.phase).toBe('counting');
    for (let t = 0; t < 0.1; t += 0.01) {
      ctx.currentTime += 0.01;
      perf += 10;
      vi.advanceTimersByTime(10);
    }
    expect(engine.phase).toBe('playing');
    expect(engine.view.slot).toBe(0);
    engine.cancel();
  });

  it('som por Bluetooth: a folha acende com a calibração e, do 2º compasso, com as batidas', () => {
    const port: InputPort = {
      id: 'midi',
      measures: MIDI_MEASURES,
      latency: { ms: 100, spread: 5 },
      calibrate: () => Promise.reject(new Error('não usada')),
      start: () => Promise.resolve(),
      stop: () => undefined,
      onHit: () => () => undefined,
    };
    const { engine, run, ends } = setup(port);
    const slots: number[] = [];
    engine.on('view', (v) => {
      if (v.slot >= 0) slots.push(v.slot);
    });
    engine.start({
      rudiment: rud(PARADIDDLE),
      bpm: 60,
      bars: 3,
      input: 'midi',
      click: true,
      audioOutput: 'bluetooth',
    });
    const t0 = START_LEAD_S + 4;
    // 10 ms de base do falso + 100 ms da calibração: a 2ª casa (t0 + 0,25) acende em t0 + 0,36.
    run(t0 + 0.35);
    expect(slots.at(-1)).toBe(0);
    run(0.02);
    expect(slots.at(-1)).toBe(1);
    // As batidas do 1º compasso chegam 60 ms depois do que a calibração previa.
    for (let k = 0; k < 16; k++) {
      engine.record({ t: (t0 + k * 0.25) * 1000 + 60, force: 0.5, source: 'midi' });
    }
    // O 2º compasso (t0 + 4) acende com 10 + 100 + 60 ms.
    run(4.15 - 0.37);
    expect(slots.at(-1)).toBeLessThan(16);
    run(0.04);
    expect(slots.at(-1)).toBe(16);
    engine.stop();
    expect(ends[0]?.attempt).toMatchObject({ output: 'bluetooth', outputMs: 10, latency: 100 });
  });

  it('som por Bluetooth: com mais de meia casa de atraso, a folha encaixa pelos acentos', () => {
    const port: InputPort = {
      id: 'midi',
      measures: MIDI_MEASURES,
      latency: { ms: 100, spread: 5 },
      calibrate: () => Promise.reject(new Error('não usada')),
      start: () => Promise.resolve(),
      stop: () => undefined,
      onHit: () => () => undefined,
    };
    const { engine, run } = setup(port);
    const slots: number[] = [];
    engine.on('view', (v) => {
      if (v.slot >= 0) slots.push(v.slot);
    });
    engine.start({
      rudiment: rud(PARADIDDLE),
      bpm: 60,
      bars: 3,
      input: 'midi',
      click: true,
      audioOutput: 'bluetooth',
    });
    const t0 = START_LEAD_S + 4;
    run(t0 + 0.4);
    // As batidas do 1º compasso chegam 290 ms depois do previsto (mais de meia casa de 250 ms),
    // fortes nas notas acentuadas do paradiddle (a 1ª e a 5ª de cada 8).
    for (let k = 0; k < 16; k++) {
      engine.record({
        t: (t0 + k * 0.25) * 1000 + 290,
        force: k % 4 === 0 ? 0.9 : 0.4,
        source: 'midi',
      });
    }
    // O 2º compasso (t0 + 4) acende com 10 + 100 + 290 ms, não 250 ms antes (a casa vizinha).
    run(4.38 - 0.4);
    expect(slots.at(-1)).toBeLessThan(16);
    run(0.04);
    expect(slots.at(-1)).toBe(16);
    engine.cancel();
  });

  it('detecta a saída do som na contagem pelo atraso declarado e usa a calibração dela', () => {
    const port: InputPort = {
      id: 'midi',
      measures: MIDI_MEASURES,
      latency: { ms: 30, spread: 5 },
      calibrate: () => Promise.reject(new Error('não usada')),
      start: () => Promise.resolve(),
      stop: () => undefined,
      onHit: () => () => undefined,
    };
    const { ctx, engine, run, ends } = setup(port);
    // O contexto declara 400 ms de saída (390 + os 10 ms de base do falso): o Bluetooth.
    (ctx as unknown as { outputLatency: number }).outputLatency = 0.39;
    engine.start({
      rudiment: rud(PARADIDDLE),
      bpm: 60,
      bars: 1,
      input: 'midi',
      click: true,
      audioOutput: 'speaker',
      outputProfiles: {
        speaker: { outputMs: 296, latency: { ms: 30, spread: 5 } },
        bluetooth: { outputMs: 400, latency: { ms: 95, spread: 9 } },
      },
    });
    run(START_LEAD_S + 4 + 3);
    engine.stop();
    expect(ends[0]?.attempt).toMatchObject({ output: 'bluetooth', outputMs: 400, latency: 95 });
    expect(port.latency).toEqual({ ms: 95, spread: 9 });
  });

  it('no alto-falante, a calibração não mexe na folha', () => {
    const port: InputPort = {
      id: 'midi',
      measures: MIDI_MEASURES,
      latency: { ms: 100, spread: 5 },
      calibrate: () => Promise.reject(new Error('não usada')),
      start: () => Promise.resolve(),
      stop: () => undefined,
      onHit: () => () => undefined,
    };
    const { engine, run, ends } = setup(port);
    const slots: number[] = [];
    engine.on('view', (v) => {
      if (v.slot >= 0) slots.push(v.slot);
    });
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 1, input: 'midi', click: true });
    run(START_LEAD_S + 4 + 0.27);
    expect(slots.at(-1)).toBe(1);
    run(2.5);
    engine.stop();
    expect(ends[0]?.attempt).toMatchObject({ output: 'speaker' });
  });

  it('a vista anda casa por casa pelo relógio', () => {
    const { engine, run } = setup();
    const slots: number[] = [];
    engine.on('view', (v) => {
      if (v.slot >= 0) slots.push(v.slot);
    });
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 1, input: 'midi', click: true });
    run(START_LEAD_S + 4 + 1.01);
    expect(slots).toEqual([0, 1, 2, 3, 4]);
    expect(engine.view).toMatchObject({ bar: 0, beat: 1, slot: 4 });
  });

  it('liga a porta da entrada no relógio da tentativa e desliga no fim (#294)', () => {
    let emit: ((b: Hit) => void) | null = null;
    let clock: AudioContext | null = null;
    let soundSchedule: SoundSchedule | null = null;
    const stop = vi.fn();
    const port: InputPort = {
      id: 'midi',
      measures: MIDI_MEASURES,
      latency: { ms: 30, spread: 4 },
      calibrate: () => Promise.reject(new Error('não usado')),
      start: (r, a) => {
        clock = r;
        soundSchedule = a;
        return Promise.resolve();
      },
      stop,
      onHit: (cb) => {
        emit = cb;
        return () => {
          emit = null;
        };
      },
    };
    const { engine, run, ctx } = setup(port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'midi', click: true });
    expect(clock).toBe(ctx);
    run(START_LEAD_S + 4 + 0.5);
    // A porta vê a agenda viva: o que já foi agendado está lá.
    expect((soundSchedule as SoundSchedule | null)?.sounds.length).toBeGreaterThan(4);
    expect(emit).not.toBeNull();
    // No fim, a porta para e a tentativa deixa de ouvir.
    run(8);
    expect(stop).toHaveBeenCalled();
    expect(emit).toBeNull();
  });

  it('a tentativa leva as batidas da porta e a latência descontada', () => {
    let emit: ((b: Hit) => void) | null = null;
    const port: InputPort = {
      id: 'midi',
      measures: MIDI_MEASURES,
      latency: { ms: 30, spread: 4 },
      calibrate: () => Promise.reject(new Error('não usado')),
      start: () => Promise.resolve(),
      stop: vi.fn(),
      onHit: (cb) => {
        emit = cb;
        return () => {
          emit = null;
        };
      },
    };
    const { engine, run, ends } = setup(port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'midi', click: true });
    run(START_LEAD_S + 4 + 0.5);
    const t0 = (START_LEAD_S + 4) * 1000;
    (emit as ((b: Hit) => void) | null)?.({
      t: t0 + 3,
      force: 0.8,
      piece: 'snare',
      source: 'midi',
    });
    run(8);
    expect(ends).toHaveLength(1);
    expect(ends[0]?.attempt?.latency).toBe(30);
    expect(ends[0]?.attempt?.hits).toEqual([
      { t: t0 + 3, force: 0.8, piece: 'snare', source: 'midi' },
    ]);
  });

  it('cancelar para a porta', () => {
    const stop = vi.fn();
    const port: InputPort = {
      id: 'midi',
      measures: MIDI_MEASURES,
      latency: null,
      calibrate: () => Promise.reject(new Error('não usado')),
      start: () => Promise.resolve(),
      stop,
      onHit: () => () => undefined,
    };
    const { engine } = setup(port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'midi', click: true });
    engine.cancel();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  /** Uma porta que, como o microfone, ainda entrega batidas depois do fim (#298). */
  function drainingPort() {
    let emit: ((b: Hit) => void) | null = null;
    let release: (() => void) | null = null;
    const drain = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const port: InputPort = {
      id: 'microphone',
      measures: { time: 'measured', accent: 'estimated', whereHit: false, hand: false },
      latency: { ms: 550, spread: 0.5 },
      calibrate: () => Promise.reject(new Error('não usado')),
      start: () => Promise.resolve(),
      stop: vi.fn(),
      onHit: (cb) => {
        emit = cb;
        return () => {
          emit = null;
        };
      },
      drain,
    };
    return {
      port,
      drain,
      emitHit: (b: Hit) => {
        emit?.(b);
      },
      release: () => {
        release?.();
      },
    };
  }

  it('espera as últimas batidas da porta antes de fechar a tentativa (#298)', async () => {
    const p = drainingPort();
    const { engine, run, ends, phases, ctx } = setup(p.port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'microphone', click: true });
    run(START_LEAD_S + 4 + 8.05);
    // A tentativa acabou, mas a porta ainda ouve: o contexto fica aberto e nada foi entregue.
    expect(engine.phase).toBe('finishing');
    expect(phases).toContain('finishing');
    expect(ends).toHaveLength(0);
    expect(ctx.state).toBe('running');
    const t0 = (START_LEAD_S + 4) * 1000;
    expect(p.drain).toHaveBeenCalledWith(expect.closeTo(t0 + 8000 + 125, 1));
    // A última batida chega agora, com o atraso do som.
    p.emitHit({ t: t0 + 7750, force: 0.5, source: 'microphone' });
    p.release();
    await vi.advanceTimersByTimeAsync(300);
    expect(ends).toHaveLength(1);
    expect(engine.phase).toBe('idle');
    expect(ends[0]?.attempt?.hits).toEqual([{ t: t0 + 7750, force: 0.5, source: 'microphone' }]);
    expect(ends[0]?.attempt?.latency).toBe(550);
    expect(ctx.state).toBe('closed');
    // Parar e ver enquanto espera não faz nada.
    expect(engine.stop()).toBeNull();
  });

  it('tocar de novo enquanto espera descarta a espera', async () => {
    const p = drainingPort();
    const { engine, run, ends } = setup(p.port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'microphone', click: true });
    run(START_LEAD_S + 4 + 8.05);
    expect(engine.phase).toBe('finishing');
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'microphone', click: true });
    expect(engine.phase).toBe('counting');
    p.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(ends).toHaveLength(0);
  });
});
