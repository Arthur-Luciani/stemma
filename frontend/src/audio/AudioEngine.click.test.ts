import { fakeAudio, type FakeBufferSource, type FakeGain } from '../test/audio';
import { AudioEngine } from './AudioEngine';
import { CLICK_LOOKAHEAD_S } from './click';

const URLS = { vocals: '/v.mp3', drums: '/d.mp3', bass: '/b.mp3', other: '/o.mp3' };
// A música acelera (0,5 → 0,4 s): uma grade fixa em 120 BPM erraria; o clique segue as reais.
const TIMES = [0.5, 1.0, 1.5, 2.0, 2.4, 2.8, 3.2, 3.6, 4.0, 4.4];
const GRID = { times: TIMES, phase: 1 };
const NORMAL = 1;
const ACCENT = 2;

async function setup(duration = 180) {
  const audio = fakeAudio();
  const engine = new AudioEngine({ ...audio.options, tickMs: 25 });
  const loading = engine.load(URLS, duration);
  for (const el of audio.media) el.loaded(duration);
  await loading;
  engine.setBeats(GRID);
  engine.setClickEnabled(true);
  const live = () => audio.ctx.bursts.filter((b) => !b.stopped);
  const when = () => live().map((b) => b.startedAt);
  return { ...audio, engine, live, when };
}

/** Anda o tempo e deixa o laço de controle agendar os cliques. */
function run(advance: (s: number) => void, seconds: number, step = 0.05) {
  for (let t = 0; t < seconds - 1e-9; t += step) {
    advance(step);
    vi.advanceTimersByTime(step * 1000);
  }
}

const burstKind = (b: FakeBufferSource) => b.buffer?.id;

describe('clique do engine (#214)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('toca em cada batida real, e só nelas', async () => {
    const { engine, ctx, advance, live } = await setup();
    engine.play();
    run(advance, 2.6);
    const times = ctx.bursts.map((b) => b.startedAt);
    // Cada clique saiu no relógio do contexto no instante da batida (a música começou em 0).
    expect(times.slice(0, 6)).toEqual([0.5, 1.0, 1.5, 2.0, 2.4].concat([2.8]));
    expect(live().length).toBeGreaterThan(0);
  });

  it('o acento cai na batida que abre o compasso (a fase)', async () => {
    const { engine, ctx, advance } = await setup();
    engine.play();
    run(advance, 4.7);
    const kinds = ctx.bursts.map(burstKind);
    // phase 1: as batidas de índice 1, 5 e 9 abrem o compasso.
    expect(kinds).toEqual([
      NORMAL,
      ACCENT,
      NORMAL,
      NORMAL,
      NORMAL,
      ACCENT,
      NORMAL,
      NORMAL,
      NORMAL,
      ACCENT,
    ]);
  });

  it('não agenda mais que a janela à frente', async () => {
    const { engine, ctx } = await setup();
    engine.play();
    for (const b of ctx.bursts) expect(b.startedAt ?? 0).toBeLessThanOrEqual(CLICK_LOOKAHEAD_S);
  });

  it('acompanha a velocidade: a 50% as batidas ficam duas vezes mais espaçadas', async () => {
    const { engine, ctx, advance } = await setup();
    engine.setSpeed(0.5);
    engine.play();
    run(advance, 2.8);
    const times = ctx.bursts.filter((b) => !b.stopped).map((b) => b.startedAt ?? 0);
    expect(times.slice(0, 3)).toEqual([1.0, 2.0, 3.0]);
  });

  it('trocar a velocidade no meio refaz o que estava agendado', async () => {
    const { engine, ctx, advance, live } = await setup();
    engine.play();
    run(advance, 1.2);
    const before = live().length;
    engine.setSpeed(0.5);
    // Os cliques à frente, contados na velocidade antiga, foram cancelados.
    expect(live().length).toBeLessThan(before + 1);
    expect(ctx.bursts.some((b) => b.stopped)).toBe(true);
    run(advance, 1.2);
    // Depois de 1,2 s de relógio a 100% a música está em 1,2: a próxima batida (1,5) sai 0,3 s
    // de música adiante = 0,6 s de relógio.
    const next = live().find((b) => (b.startedAt ?? 0) > 1.2 + 1e-9);
    expect(next?.startedAt).toBeCloseTo(1.2 + 0.6, 5);
  });

  it('seek cancela o agendado e recomeça das batidas do novo ponto', async () => {
    const { engine, ctx, advance, when } = await setup();
    engine.play();
    run(advance, 0.4);
    engine.seek(3.0);
    expect(ctx.bursts.filter((b) => !b.stopped)).toHaveLength(0);
    run(advance, 0.6);
    // A música está em ~3,4 s depois de 0,4 + 0,6 s de relógio: a batida de 3,6 já saiu.
    expect(when().every((t) => (t ?? 0) > 0.4)).toBe(true);
  });

  it('pausar para os cliques que ainda não tocaram', async () => {
    const { engine, ctx, advance } = await setup();
    engine.play();
    run(advance, 0.3);
    engine.pause();
    expect(ctx.bursts.every((b) => b.stopped)).toBe(true);
  });

  it('com o loop, não agenda as batidas depois do B', async () => {
    const { engine, ctx, advance } = await setup();
    engine.setLoop(0.2, 1.2);
    engine.seek(0.2);
    engine.play();
    run(advance, 0.9);
    const beats = ctx.bursts.map((b) => b.startedAt ?? 0);
    expect(beats.length).toBeGreaterThan(0);
    // Nenhuma batida de música depois de 1,2 foi agendada antes da volta (tudo ≤ B no relógio).
    expect(Math.max(...beats)).toBeLessThanOrEqual(1.2 + 1e-9);
  });

  it('desligado ou sem batidas, não toca', async () => {
    const { engine, ctx, advance } = await setup();
    engine.setClickEnabled(false);
    engine.play();
    run(advance, 1);
    expect(ctx.bursts).toHaveLength(0);
    engine.pause();
    engine.setClickEnabled(true);
    engine.setBeats(null);
    engine.play();
    run(advance, 1);
    expect(ctx.bursts).toHaveLength(0);
    expect(engine.clickSettings.ready).toBe(false);
  });

  it('volume e mudo do clique vão para o ganho do clique, fora do mix dos stems', async () => {
    const { engine, ctx } = await setup();
    const gain = ctx.gains[4] as FakeGain;
    engine.setClickLevel({ volume: 40, mute: false });
    expect(gain.gain.value).toBeCloseTo(0.4);
    engine.setClickLevel({ volume: 40, mute: true });
    expect(gain.gain.value).toBe(0);
    // Solo num stem não cala o clique.
    engine.setClickLevel({ volume: 100, mute: false });
    engine.setControl('drums', { solo: true });
    expect(gain.gain.value).toBe(1);
  });

  it('emite o estado do clique para a tela', () => {
    const audio = fakeAudio();
    const engine = new AudioEngine(audio.options);
    const seen: boolean[] = [];
    engine.on('click', (s) => seen.push(s.enabled));
    engine.setClickEnabled(true);
    engine.setClickEnabled(true);
    engine.setClickEnabled(false);
    expect(seen).toEqual([true, false]);
  });
});

describe('contagem de 1 compasso (#214)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('conta 4 tempos no andamento do ponto e só então toca', async () => {
    const { engine, ctx, media, advance } = await setup();
    engine.setCountIn(true);
    const counting: boolean[] = [];
    engine.on('countin', (c) => counting.push(c));
    engine.play();
    expect(engine.countingIn).toBe(true);
    expect(engine.state).toBe('paused');
    expect(media.every((m) => m.paused)).toBe(true);
    // 4 cliques, o primeiro acentuado, espaçados do período das batidas (0,5 s) a 100%.
    const clicks = ctx.bursts.map((b) => b.startedAt ?? 0);
    expect(clicks).toHaveLength(4);
    expect((clicks[1] ?? 0) - (clicks[0] ?? 0)).toBeCloseTo(0.5);
    expect((clicks[3] ?? 0) - (clicks[2] ?? 0)).toBeCloseTo(0.5);
    expect(ctx.bursts.map(burstKind)).toEqual([ACCENT, NORMAL, NORMAL, NORMAL]);

    advance(2.2);
    vi.advanceTimersByTime(2200);
    expect(engine.countingIn).toBe(false);
    expect(engine.state).toBe('playing');
    expect(counting).toEqual([true, false]);
  });

  it('na metade da velocidade a contagem dura o dobro', async () => {
    const { engine, ctx } = await setup();
    engine.setCountIn(true);
    engine.setSpeed(0.5);
    engine.play();
    const clicks = ctx.bursts.map((b) => b.startedAt ?? 0);
    expect((clicks[1] ?? 0) - (clicks[0] ?? 0)).toBeCloseTo(1.0);
  });

  it('pausar na contagem cancela: a música não começa', async () => {
    const { engine, ctx, media } = await setup();
    engine.setCountIn(true);
    engine.play();
    engine.pause();
    expect(engine.countingIn).toBe(false);
    expect(ctx.bursts.every((b) => b.stopped)).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(engine.state).toBe('paused');
    expect(media.every((m) => m.paused)).toBe(true);
  });

  it('apertar play de novo na contagem cancela (o play já parece tocando)', async () => {
    const { engine } = await setup();
    engine.setCountIn(true);
    engine.play();
    engine.toggle();
    expect(engine.countingIn).toBe(false);
    expect(engine.state).toBe('paused');
  });

  it('sem contagem ligada, toca na hora', async () => {
    const { engine, media } = await setup();
    engine.play();
    expect(engine.countingIn).toBe(false);
    expect(media.every((m) => !m.paused)).toBe(true);
  });
});
