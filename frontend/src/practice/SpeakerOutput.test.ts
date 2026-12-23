import type { PlannedSound } from '../api/types';
import { FakeAudioContext } from '../test/audio';
import type { DueSound } from './SoundScheduler';
import { soundKind, SpeakerOutput } from './SpeakerOutput';

const due = (i: number, atS: number, sound: Partial<PlannedSound> = {}): DueSound => ({
  i,
  at: atS * 1000,
  sound: { t_ms: 0, kind: 'click', strong: false, count_in: false, ...sound },
});

function setup() {
  const ctx = new FakeAudioContext();
  const clock = { now: 9000 };
  const output = new SpeakerOutput(ctx as unknown as AudioContext, () => clock.now);
  return { ctx, clock, output };
}

describe('o som pelo alto-falante (#333)', () => {
  it('cada som do plano tem o som do app', () => {
    expect(soundKind({ kind: 'click', strong: true })).toBe('strongClick');
    expect(soundKind({ kind: 'click', strong: false })).toBe('click');
    expect(soundKind({ kind: 'rudiment', strong: true })).toBe('accent');
    expect(soundKind({ kind: 'rudiment', strong: false })).toBe('tap');
    expect(soundKind({ kind: 'grace', strong: false })).toBe('grace');
  });

  it('agenda no relógio do contexto e registra o que agendou, para o bruto e o microfone', () => {
    const { ctx, output } = setup();
    ctx.currentTime = 2;
    output.play([
      due(0, 2.1, { count_in: true, strong: true }),
      due(1, 2.1, { count_in: true, kind: 'rudiment' }),
      due(2, 2.2, { kind: 'rudiment', strong: true }),
      // Já passou da hora: sai agora, e o registro diz quando saiu.
      due(3, 1.99, { kind: 'grace' }),
    ]);
    expect(ctx.bursts.map((b) => b.startedAt)).toEqual([2.1, 2.1, 2.2, 2]);
    expect(output.played).toEqual([
      { i: 0, scheduled_ctx_s: 2.1 },
      { i: 1, scheduled_ctx_s: 2.1 },
      { i: 2, scheduled_ctx_s: 2.2 },
      { i: 3, scheduled_ctx_s: 2 },
    ]);
    // Os cliques da contagem não levam a marca: é por eles que o microfone mede o atraso.
    expect(output.playedSounds.sounds).toEqual([
      { t: 2100, kind: 'strongClick' },
      { t: 2100, kind: 'tap', countIn: true },
      { t: 2200, kind: 'accent' },
      { t: 2000, kind: 'grace' },
    ]);
  });

  it('desligar o Clique corta só os que ainda não soaram, e eles saem dos registros', () => {
    const { ctx, output } = setup();
    ctx.currentTime = 2;
    const live = output.playedSounds;
    output.play([due(0, 2.01), due(1, 2.1), due(2, 2.1, { kind: 'rudiment' })]);
    ctx.currentTime = 2.05;
    output.cutClicks();
    expect(ctx.bursts.map((b) => b.stopped)).toEqual([false, true, false]);
    expect(output.played.map((p) => p.i)).toEqual([0, 2]);
    expect(live.sounds.map((s) => s.kind)).toEqual(['click', 'tap']);
    output.silence();
    expect(output.played.map((p) => p.i)).toEqual([0]);
  });

  it('guarda os dois relógios a cada 200 ms, até fechar', () => {
    vi.useFakeTimers();
    try {
      const { ctx, clock, output } = setup();
      output.recordClock();
      ctx.currentTime = 0.2;
      clock.now = 9200;
      vi.advanceTimersByTime(200);
      expect(output.clock).toEqual([
        { perf_ms: 9000, ctx_s: 0, output_latency_s: 0, base_latency_s: 0.01 },
        { perf_ms: 9200, ctx_s: 0.2, output_latency_s: 0, base_latency_s: 0.01 },
      ]);
      output.close(250);
      vi.advanceTimersByTime(200);
      expect(output.clock).toHaveLength(2);
      expect(ctx.state).not.toBe('closed');
      vi.advanceTimersByTime(100);
      expect(ctx.state).toBe('closed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('o que se ouve sai depois do que foi entregue', () => {
    const { ctx, output } = setup();
    Object.assign(ctx, { outputLatency: 0.29 });
    ctx.currentTime = 5;
    expect(output.now()).toBe(5000);
    expect(output.heard()).toBeCloseTo(4700);
  });
});
