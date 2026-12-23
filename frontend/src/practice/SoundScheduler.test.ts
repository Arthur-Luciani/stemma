import type { PlannedSound, PracticePlan } from '../api/types';
import { makePlan, rudimentByNumber } from '../test/practicePlan';
import {
  attemptGrid,
  COUNT_IN_BEATS,
  nextChangeMs,
  positionAt,
  type AttemptPosition,
} from './schedule';
import { SoundScheduler, START_LEAD_MS, type DueSound, type SoundOutput } from './SoundScheduler';
import type { WakeTimer } from './wakeTimer';

/** Um relógio que anda só até o próximo alarme: cada despertar cai na hora exata, mais `late`. */
class FakeClock implements WakeTimer {
  now = 1000;
  late = 0;
  private at = Infinity;
  private cb: (() => void) | null = null;

  wake(ms: number, cb: () => void): void {
    this.at = this.now + ms;
    this.cb = cb;
  }
  cancel(): void {
    this.cb = null;
  }
  run(ms: number): void {
    const end = this.now + ms;
    while (this.cb && this.at + this.late <= end) {
      const { cb } = this;
      this.cb = null;
      this.now = this.at + this.late;
      cb();
    }
    this.now = end;
  }
}

function setup(opts: { plan?: PracticePlan; click?: boolean; output?: Partial<SoundOutput> } = {}) {
  const clock = new FakeClock();
  const plan = opts.plan ?? makePlan(rudimentByNumber(16), 60, 1);
  const played: (DueSound & { now: number })[] = [];
  const cutClicks = vi.fn<() => void>();
  const output: SoundOutput = {
    lookaheadMs: 0,
    maxLateMs: 50,
    now: () => clock.now,
    heard: () => clock.now,
    play: (sounds) => {
      played.push(...sounds.map((s) => ({ ...s, now: clock.now })));
      return undefined;
    },
    cutClicks,
    ...opts.output,
  };
  const positions: AttemptPosition[] = [];
  const ends: [number, boolean][] = [];
  const grid = attemptGrid(plan.slot_ms, 4, 1);
  const scheduler = new SoundScheduler({
    sounds: plan.sounds,
    leadMs: COUNT_IN_BEATS * grid.beatMs,
    durationMs: grid.durationMs,
    output,
    timer: clock,
    now: () => clock.now,
    click: opts.click ?? true,
    onTime: (ms) => {
      const position = positionAt(grid, ms);
      positions.push(position);
      return nextChangeMs(grid, position);
    },
    onEnd: (ms, whole) => ends.push([ms, whole]),
  });
  return { clock, plan, played, output, cutClicks, positions, ends, scheduler };
}

describe('agenda dos sons (#333)', () => {
  it('toca cada som do plano em t0 + t_ms, com a posição dele na lista', () => {
    const { clock, plan, played, scheduler, ends } = setup();
    expect(scheduler.t0).toBe(1000 + START_LEAD_MS + 4000);
    scheduler.start();
    clock.run(START_LEAD_MS + 8000 + 100);
    expect(played.map((p) => p.i)).toEqual(plan.sounds.map((_, i) => i));
    for (const p of played) {
      expect(p.at).toBe(scheduler.t0 + p.sound.t_ms);
      // Os temporizadores contam em ms inteiros: nunca antes da hora, e no máximo 1 ms depois.
      expect(p.now - p.at).toBeGreaterThanOrEqual(0);
      expect(p.now - p.at).toBeLessThanOrEqual(1);
    }
    expect(ends).toEqual([[4000, true]]);
  });

  it('o atraso de um despertar não passa para o seguinte', () => {
    const { clock, played, scheduler } = setup();
    clock.late = 7;
    scheduler.start();
    clock.run(START_LEAD_MS + 8000 + 100);
    expect(played).toHaveLength(40);
    expect(Math.max(...played.map((p) => p.now - p.at))).toBeLessThanOrEqual(8);
  });

  it('a folha acende casa por casa, pelo que se ouve, e nunca volta', () => {
    let delay = 200;
    const s = setup({ output: { heard: () => s.clock.now - delay } });
    s.scheduler.start();
    s.clock.run(START_LEAD_MS + 4000 + 190);
    // O primeiro tempo já foi entregue, mas ainda não se ouve.
    expect(s.positions.at(-1)?.phase).toBe('count');
    s.clock.run(20);
    expect(s.positions.at(-1)).toMatchObject({ phase: 'play', slot: 0 });
    s.clock.run(1000);
    expect(s.positions.at(-1)?.slot).toBe(4);
    // A leitura do relógio oscilou para trás.
    delay = 600;
    s.clock.run(100);
    expect(s.positions.at(-1)?.slot).toBe(4);
  });

  it('com o Clique desligado, os cliques são pulados e podem voltar no meio', () => {
    const { clock, plan, played, scheduler, cutClicks } = setup({ click: false });
    scheduler.start();
    clock.run(START_LEAD_MS + 4000 + 900);
    expect(played.some((p) => p.sound.kind === 'click')).toBe(false);
    // A posição na lista não muda: o bruto cita os mesmos números com o clique ou sem ele.
    expect(played.every((p) => plan.sounds[p.i] === p.sound)).toBe(true);
    scheduler.setClick(true);
    clock.run(1000);
    expect(played.filter((p) => p.sound.kind === 'click').map((p) => p.sound.t_ms)).toEqual([1000]);
    expect(cutClicks).not.toHaveBeenCalled();
    scheduler.setClick(false);
    expect(cutClicks).toHaveBeenCalledTimes(1);
  });

  it('com a saída ocupada, espera, e o que passou da hora não toca', async () => {
    const sound = (t_ms: number): PlannedSound => ({
      t_ms,
      kind: 'rudiment',
      strong: false,
      count_in: false,
    });
    const plan: PracticePlan = {
      ...makePlan(rudimentByNumber(16), 60, 1),
      sounds: [0, 10, 100, 150].map(sound),
    };
    let release: () => void = () => undefined;
    const batches: number[][] = [];
    const s = setup({
      plan,
      output: {
        play: (due) => {
          batches.push(due.map((d) => d.i));
          return new Promise<void>((resolve) => {
            release = resolve;
          });
        },
      },
    });
    s.scheduler.start();
    s.clock.run(START_LEAD_MS + 4000 + 120);
    expect(batches).toEqual([[0]]);
    // A escrita de 0 só acabou em 120 ms: o de 10 está 110 ms atrasado, e o de 100, só 20.
    release();
    await Promise.resolve();
    expect(batches).toEqual([[0], [2]]);
    release();
    await Promise.resolve();
    s.clock.run(40);
    expect(batches).toEqual([[0], [2], [3]]);
  });

  it('com a página congelada, acaba onde parou, sem despejar os sons', () => {
    const { clock, played, scheduler, ends } = setup();
    scheduler.start();
    clock.run(START_LEAD_MS + 4000 + 2010);
    const before = played.length;
    // O app ficou em segundo plano por 32 s.
    clock.late = 32_000;
    clock.run(40_000);
    expect(played).toHaveLength(before);
    expect(ends).toHaveLength(1);
    const [ms, whole] = ends[0] ?? [];
    expect(whole).toBe(false);
    expect(ms).toBeGreaterThanOrEqual(2000);
    expect(ms).toBeLessThan(2020);
  });

  it('parar corta o resto', () => {
    const { clock, played, scheduler, ends } = setup();
    scheduler.start();
    clock.run(START_LEAD_MS + 5000);
    const before = played.length;
    scheduler.stop();
    clock.run(5000);
    expect(played).toHaveLength(before);
    expect(ends).toEqual([]);
  });
});
