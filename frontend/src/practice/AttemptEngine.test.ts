import type { Rudiment } from '../api/types';
import { FakeAudioContext, type FakeBufferSource } from '../test/audio';
import { makeRudiments } from '../test/fixtures';
import { AttemptEngine, START_LEAD_S, type AttemptEnd, type AttemptPhase } from './AttemptEngine';
import { MEDE_MIDI } from './ports/midi';
import type { PortaDeEntrada } from './ports/types';
import type { AgendaDeSom, Batida } from './types';

const rud = (n: number): Rudiment => {
  const r = makeRudiments().find((x) => x.n === n);
  if (!r) throw new Error(`rudimento ${String(n)}`);
  return r;
};

function setup(port?: PortaDeEntrada) {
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
    const sons = engine.agenda.sons;
    // Depois do fim a agenda é da tentativa que acabou: vazia.
    expect(sons).toEqual([]);
    const starts = ctx.bursts.map((b) => b.startedAt ?? NaN).sort((a, b) => a - b);
    // 4 cliques da contagem + 4 cliques + 16 notas.
    expect(starts).toHaveLength(24);
    expect(starts[0]).toBeCloseTo(START_LEAD_S);
    expect(starts[3]).toBeCloseTo(START_LEAD_S + 3);
    // O primeiro tempo: o clique forte e a primeira nota juntos.
    expect(starts[4]).toBeCloseTo(t0);
    expect(starts[5]).toBeCloseTo(t0);
    expect(starts[6]).toBeCloseTo(t0 + 0.25);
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
    const sons = engine.agenda.sons;
    const t0 = (START_LEAD_S + 2) * 1000;
    expect(sons.filter((s) => s.tipo === 'cliqueForte').map((s) => s.t)).toEqual([
      expect.closeTo(START_LEAD_S * 1000, 6),
      expect.closeTo(t0, 6),
    ]);
    expect(sons.some((s) => s.tipo === 'acento' && Math.abs(s.t - t0) < 1e-6)).toBe(true);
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
    expect(engine.agenda.sons.slice(-after.length).every((s) => !s.tipo.startsWith('clique'))).toBe(
      true,
    );
    expect(live().length).toBeGreaterThan(0);
  });

  it('a duração fecha no fim do último compasso e monta a tentativa', () => {
    const { engine, run, ends } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 120, bars: 4, input: 'microfone', click: true });
    run(START_LEAD_S + 2 + 7.9);
    expect(engine.phase).toBe('playing');
    engine.record({ t: (START_LEAD_S + 2.5) * 1000, forca: 0.8, origem: 'microfone' });
    run(0.2);
    expect(engine.phase).toBe('idle');
    const [end] = ends;
    expect(end?.parou).toBe(false);
    expect(end?.tentativa).toMatchObject({
      rudimento: PARADIDDLE,
      bpm: 120,
      entrada: 'microfone',
      compassosPedidos: 4,
      compassosTocados: 4,
      tocadoMs: 8000,
      t0: expect.closeTo((START_LEAD_S + 2) * 1000, 6) as number,
    });
    expect(end?.tentativa?.batidas).toHaveLength(1);
    expect(end?.tentativa?.latencia).toBeUndefined();
  });

  it('Parar e ver guarda os compassos começados e o total previsto', () => {
    const { engine, run } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 8, input: 'midi', click: true });
    run(START_LEAD_S + 4 + 5.5);
    const end = engine.stop();
    expect(end?.parou).toBe(true);
    expect(end?.compassosTocados).toBe(2);
    expect(end?.compassosPedidos).toBe(8);
    expect(end?.tentativa?.tocadoMs).toBeCloseTo(5500, 0);
    expect(engine.phase).toBe('idle');
  });

  it('com menos de 8 notas não há tentativa', () => {
    const { engine, run } = setup();
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 4, input: 'midi', click: true });
    run(START_LEAD_S + 4 + 1.5);
    const end = engine.stop();
    expect(end?.notas).toBe(7);
    expect(end?.tentativa).toBeNull();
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
    let emit: ((b: Batida) => void) | null = null;
    let relogio: AudioContext | null = null;
    let agenda: AgendaDeSom | null = null;
    const parar = vi.fn();
    const port: PortaDeEntrada = {
      id: 'midi',
      mede: MEDE_MIDI,
      latencia: { ms: 30, variacao: 4 },
      calibrar: () => Promise.reject(new Error('não usado')),
      iniciar: (r, a) => {
        relogio = r;
        agenda = a;
        return Promise.resolve();
      },
      parar,
      aoBater: (cb) => {
        emit = cb;
        return () => {
          emit = null;
        };
      },
    };
    const { engine, run, ctx } = setup(port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'midi', click: true });
    expect(relogio).toBe(ctx);
    run(START_LEAD_S + 4 + 0.5);
    // A porta vê a agenda viva: o que já foi agendado está lá.
    expect((agenda as AgendaDeSom | null)?.sons.length).toBeGreaterThan(4);
    expect(emit).not.toBeNull();
    // No fim, a porta para e a tentativa deixa de ouvir.
    run(8);
    expect(parar).toHaveBeenCalled();
    expect(emit).toBeNull();
  });

  it('a tentativa leva as batidas da porta e a latência descontada', () => {
    let emit: ((b: Batida) => void) | null = null;
    const port: PortaDeEntrada = {
      id: 'midi',
      mede: MEDE_MIDI,
      latencia: { ms: 30, variacao: 4 },
      calibrar: () => Promise.reject(new Error('não usado')),
      iniciar: () => Promise.resolve(),
      parar: vi.fn(),
      aoBater: (cb) => {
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
    (emit as ((b: Batida) => void) | null)?.({
      t: t0 + 3,
      forca: 0.8,
      peca: 'caixa',
      origem: 'midi',
    });
    run(8);
    expect(ends).toHaveLength(1);
    expect(ends[0]?.tentativa?.latencia).toBe(30);
    expect(ends[0]?.tentativa?.batidas).toEqual([
      { t: t0 + 3, forca: 0.8, peca: 'caixa', origem: 'midi' },
    ]);
  });

  it('cancelar para a porta', () => {
    const parar = vi.fn();
    const port: PortaDeEntrada = {
      id: 'midi',
      mede: MEDE_MIDI,
      latencia: null,
      calibrar: () => Promise.reject(new Error('não usado')),
      iniciar: () => Promise.resolve(),
      parar,
      aoBater: () => () => undefined,
    };
    const { engine } = setup(port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'midi', click: true });
    engine.cancel();
    expect(parar).toHaveBeenCalledTimes(1);
  });

  /** Uma porta que, como o microfone, ainda entrega batidas depois do fim (#298). */
  function portaQueDrena() {
    let emit: ((b: Batida) => void) | null = null;
    let soltar: (() => void) | null = null;
    const drenar = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          soltar = resolve;
        }),
    );
    const port: PortaDeEntrada = {
      id: 'microfone',
      mede: { tempo: 'medido', acento: 'estimado', ondeBateu: false, mao: false },
      latencia: { ms: 550, variacao: 0.5 },
      calibrar: () => Promise.reject(new Error('não usado')),
      iniciar: () => Promise.resolve(),
      parar: vi.fn(),
      aoBater: (cb) => {
        emit = cb;
        return () => {
          emit = null;
        };
      },
      drenar,
    };
    return {
      port,
      drenar,
      bater: (b: Batida) => {
        emit?.(b);
      },
      soltar: () => {
        soltar?.();
      },
    };
  }

  it('espera as últimas batidas da porta antes de fechar a tentativa (#298)', async () => {
    const p = portaQueDrena();
    const { engine, run, ends, phases, ctx } = setup(p.port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'microfone', click: true });
    run(START_LEAD_S + 4 + 8.05);
    // A tentativa acabou, mas a porta ainda ouve: o contexto fica aberto e nada foi entregue.
    expect(engine.phase).toBe('finishing');
    expect(phases).toContain('finishing');
    expect(ends).toHaveLength(0);
    expect(ctx.state).toBe('running');
    const t0 = (START_LEAD_S + 4) * 1000;
    expect(p.drenar).toHaveBeenCalledWith(expect.closeTo(t0 + 8000 + 125, 1));
    // A última batida chega agora, com o atraso do som.
    p.bater({ t: t0 + 7750, forca: 0.5, origem: 'microfone' });
    p.soltar();
    await vi.advanceTimersByTimeAsync(300);
    expect(ends).toHaveLength(1);
    expect(engine.phase).toBe('idle');
    expect(ends[0]?.tentativa?.batidas).toEqual([
      { t: t0 + 7750, forca: 0.5, origem: 'microfone' },
    ]);
    expect(ends[0]?.tentativa?.latencia).toBe(550);
    expect(ctx.state).toBe('closed');
    // Parar e ver enquanto espera não faz nada.
    expect(engine.stop()).toBeNull();
  });

  it('tocar de novo enquanto espera descarta a espera', async () => {
    const p = portaQueDrena();
    const { engine, run, ends } = setup(p.port);
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'microfone', click: true });
    run(START_LEAD_S + 4 + 8.05);
    expect(engine.phase).toBe('finishing');
    engine.start({ rudiment: rud(PARADIDDLE), bpm: 60, bars: 2, input: 'microfone', click: true });
    expect(engine.phase).toBe('counting');
    p.soltar();
    await vi.advanceTimersByTimeAsync(0);
    expect(ends).toHaveLength(0);
  });
});
