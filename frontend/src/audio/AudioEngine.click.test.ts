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

  it('mudar o Tempo 1 tocando troca o acento na hora, sem pausar', async () => {
    const { engine, ctx, advance, live } = await setup();
    engine.play();
    run(advance, 0.7);
    // Agendadas: a batida 0 (0,5 s, normal) e a 1 (1,0 s, o acento da fase 1).
    expect(live().map(burstKind)).toEqual([NORMAL, ACCENT]);
    // Ajuste +1: o acento passa para a batida de índice 2 (1,5 s); a de 1,0 s já vira normal.
    engine.setBeats({ ...GRID, offset: 1 });
    const ahead = live().filter((b) => (b.startedAt ?? 0) > ctx.currentTime);
    expect(ahead.map((b) => [b.startedAt, burstKind(b)])).toEqual([[1.0, NORMAL]]);
    run(advance, 0.9);
    expect(engine.state).toBe('playing');
    const at = (t: number) => ctx.bursts.find((b) => b.startedAt === t && !b.stopped);
    expect(burstKind(at(1.5) as FakeBufferSource)).toBe(ACCENT);
  });

  it('beatSlot diz qual batida soa (da fase medida) e some parado ou sem batidas', async () => {
    const { engine, advance } = await setup();
    expect(engine.beatSlot()).toBeNull();
    engine.seek(2.05);
    engine.play();
    run(advance, 0.01);
    // A batida de 2,0 s é a de índice 3; fase 1 → batida 2 do compasso (0–3).
    expect(engine.beatSlot()).toBe(2);
    engine.pause();
    expect(engine.beatSlot()).toBeNull();
    engine.setBeats(null);
    engine.play();
    expect(engine.beatSlot()).toBeNull();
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
    // 4 cliques espaçados do período das batidas (0,5 s) a 100%; a música entra na batida 0.
    const clicks = ctx.bursts.map((b) => b.startedAt ?? 0);
    expect(clicks).toHaveLength(4);
    expect((clicks[1] ?? 0) - (clicks[0] ?? 0)).toBeCloseTo(0.5);
    expect((clicks[3] ?? 0) - (clicks[2] ?? 0)).toBeCloseTo(0.5);
    // Fase 1: a batida 1 abre o compasso, então os cliques são as batidas −4…−1 (o 2º acentua).
    expect(ctx.bursts.map(burstKind)).toEqual([NORMAL, ACCENT, NORMAL, NORMAL]);

    run(advance, 2.2);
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

  it('com a rampa do loop, depois da volta os cliques saem na velocidade nova, sem sobras', async () => {
    const { engine, ctx, advance, live } = await setup();
    const times = Array.from({ length: 120 }, (_, i) => 0.5 + i * 0.5);
    engine.setBeats({ times, phase: 0 });
    engine.setLoop(10, 12);
    engine.setRamp({ bpm: 120, start: 100, step: 6, end: 120 });
    engine.setSpeed(100 / 120);
    engine.seek(10);
    engine.play();
    run(advance, 1.0);
    // Antes da volta: batidas de 0,5 s de música a 100/120 → 0,6 s de relógio.
    const before = live().map((b) => b.startedAt ?? 0);
    expect((before[1] ?? 0) - (before[0] ?? 0)).toBeCloseTo(0.6);
    // A volta (2 s de música = 2,4 s de relógio) passa; a velocidade sobe para 106 BPM.
    run(advance, 1.9);
    expect(Math.round(engine.speed * 120)).toBe(106);
    const startAfter = ctx.currentTime;
    const after = live()
      .map((b) => b.startedAt ?? 0)
      .filter((t) => t > startAfter - 0.001);
    expect(after.length).toBeGreaterThan(0);
    // Nenhum clique de antes da volta sobrou agendado, e não há dois no mesmo instante.
    expect(new Set(after.map((t) => t.toFixed(4))).size).toBe(after.length);
    const all = live().map((b) => b.startedAt ?? 0);
    const post = all.filter((t) => t > startAfter);
    for (let i = 1; i < post.length; i += 1) {
      expect((post[i] ?? 0) - (post[i - 1] ?? 0)).toBeCloseTo(0.5 / (106 / 120), 2);
    }
  });
});

/** Roda a contagem de `position` e devolve os cliques dela, o instante do play e o clique seguinte. */
async function countFrom(
  position: number,
  options: {
    speed?: number;
    grid?: typeof GRID & { offset?: number };
    loop?: [number, number];
  } = {},
) {
  const ctxs = await setup();
  const { engine, ctx, advance } = ctxs;
  if (options.grid) engine.setBeats(options.grid);
  if (options.loop) engine.setLoop(...options.loop);
  engine.setCountIn(true);
  if (options.speed) engine.setSpeed(options.speed);
  engine.seek(position);
  let playedAt = NaN;
  let startedAt = NaN;
  engine.on('countin', (counting) => {
    if (counting) return;
    playedAt = ctx.currentTime;
    startedAt = engine.getPosition();
  });
  engine.play();
  const clicks = ctx.bursts.map((b) => b.startedAt ?? 0);
  expect(clicks).toHaveLength(4);
  const kinds = ctx.bursts.map(burstKind);
  run(advance, 6, 0.001);
  const next = ctx.bursts[4];
  return { ...ctxs, clicks, kinds, playedAt, startedAt, next };
}

describe('contagem encaixada na grade (#251)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Instantes (relógio) relativos ao último clique: o seguinte cai 1 período depois, e a música
  // entra `lead` (distância até a batida real k) antes dele.
  it('de uma posição fora da batida, a batida k cai 1 tempo depois do último clique', async () => {
    const r = await countFrom(0.8); // próxima batida: 1,0 s (lead 0,2); período 0,5
    const last = r.clicks[3] ?? 0;
    expect(r.next?.startedAt).toBeCloseTo(last + 0.5, 9);
    expect(r.playedAt).toBeCloseTo(last + 0.5 - 0.2, 2);
    expect(r.engine.state).toBe('playing');
    // A posição escolhida não mudou.
    expect(r.startedAt).toBeCloseTo(0.8, 6);
  });

  it('de uma posição em cima da batida, a música entra junto do tempo seguinte', async () => {
    const r = await countFrom(1.0);
    const last = r.clicks[3] ?? 0;
    expect(r.playedAt).toBeCloseTo(last + 0.5, 2);
    expect(r.next?.startedAt).toBeCloseTo(last + 0.5, 9);
  });

  it('no clique contínuo não há vão nem clique repetido entre contagem e música', async () => {
    const r = await countFrom(0.8);
    const starts = r.ctx.bursts.filter((b) => !b.stopped).map((b) => b.startedAt ?? 0);
    expect(starts.slice(0, 7).map((t, i, all) => (i ? t - (all[i - 1] ?? 0) : 0.5))).toEqual(
      [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5].map((v) => expect.closeTo(v, 6) as unknown as number),
    );
  });

  it.each([0.5, 1.5])(
    'na velocidade %s o período e a distância escalam pela taxa',
    async (rate) => {
      const r = await countFrom(0.8, { speed: rate });
      const gap = 0.5 / rate;
      expect((r.clicks[1] ?? 0) - (r.clicks[0] ?? 0)).toBeCloseTo(gap, 9);
      const last = r.clicks[3] ?? 0;
      expect(r.next?.startedAt).toBeCloseTo(last + gap, 9);
      expect(r.playedAt).toBeCloseTo(last + gap - 0.2 / rate, 2);
    },
  );

  it('o acento acompanha phase e offset da grade', async () => {
    // A música entra na batida 1 (k = 1): os cliques são os índices −3…0.
    const base = await countFrom(0.8, { grid: { times: TIMES, phase: 1 } });
    expect(base.kinds).toEqual([ACCENT, NORMAL, NORMAL, NORMAL]);
    const shifted = await countFrom(0.8, { grid: { times: TIMES, phase: 1, offset: 2 } });
    // Abre o compasso o índice 3: nenhum dos −3…0; o acento mais próximo cai em −1 (3 − 4).
    expect(shifted.kinds).toEqual([NORMAL, NORMAL, ACCENT, NORMAL]);
  });

  it('com o loop A–B entra no A quando a próxima batida já é depois do B', async () => {
    const r = await countFrom(1.1, { loop: [0.6, 1.2] }); // batida seguinte: 1,5 s ≥ B
    // Do A (0,6 s) a próxima batida é a de 1,0 s: lead 0,4; o último clique cai 0,5 antes da batida.
    const last = r.clicks[3] ?? 0;
    expect(r.playedAt).toBeCloseTo(last + 0.5 - 0.4, 2);
    expect(r.next?.startedAt).toBeCloseTo(last + 0.5, 9);
    expect(r.startedAt).toBeCloseTo(0.6, 6);
  });

  it('seek durante a contagem refaz os cliques para a nova posição', async () => {
    const { engine, ctx, advance } = await setup();
    engine.setCountIn(true);
    engine.seek(0.8);
    engine.play();
    run(advance, 0.2, 0.001);
    engine.seek(1.2);
    expect(engine.countingIn).toBe(true);
    const live = ctx.bursts.filter((b) => !b.stopped);
    expect(live).toHaveLength(4);
    run(advance, 6, 0.001);
    expect(engine.state).toBe('playing');
    // Depois do último clique da contagem refeita vem a batida 1,5 s, uma vez só.
    const last = live[3]?.startedAt ?? 0;
    const after = ctx.bursts.filter((b) => !b.stopped && (b.startedAt ?? 0) > last);
    expect(after[0]?.startedAt).toBeCloseTo(last + 0.5, 9);
  });
});
