import { fakeAudio, FakeStretch, type FakeGain, type FakeMedia } from '../test/audio';
import { AudioEngine } from './AudioEngine';
import { pitchCompensation, STRETCH_ONSET_DELAY_S, type StretchNode } from './stretch';

const URLS = { vocals: '/v.mp3', drums: '/d.mp3', bass: '/b.mp3', other: '/o.mp3' };
const LATENCY = 0.12;
// 120 BPM: uma batida a cada 0,5 s de música.
const GRID = { times: Array.from({ length: 40 }, (_, i) => 0.5 * (i + 1)), phase: 0 };

async function setup(createStretch?: () => Promise<StretchNode | null>) {
  const audio = fakeAudio();
  const nodes: FakeStretch[] = [];
  const factory =
    createStretch ??
    (() => {
      const node = new FakeStretch(LATENCY);
      nodes.push(node);
      return Promise.resolve(node as unknown as StretchNode);
    });
  const create = vi.fn(factory);
  const engine = new AudioEngine({ ...audio.options, createStretch: create, tickMs: 25 });
  const loading = engine.load(URLS, 180);
  for (const el of audio.media) el.loaded(180);
  await loading;
  const el = (i: number) => audio.media[i] as FakeMedia;
  return { ...audio, engine, nodes, create, el };
}

const engaged = (engine: AudioEngine) =>
  vi.waitFor(() => {
    expect(engine.stretching).toBe(true);
  });

describe('esticador Signalsmith (#224, ADR 0035)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('pitchCompensation desfaz o tom da taxa', () => {
    expect(pitchCompensation(1)).toBe(0);
    expect(pitchCompensation(0.5)).toBeCloseTo(12);
    expect(pitchCompensation(2)).toBeCloseTo(-12);
    expect(pitchCompensation(1.35)).toBeCloseTo(-5.2, 1);
  });

  it('em 100% não carrega nada e o áudio fica no caminho nativo', async () => {
    const { engine, create, el } = await setup();
    engine.play();
    engine.setSpeed(1);
    expect(create).not.toHaveBeenCalled();
    expect(engine.stretching).toBe(false);
    expect(el(0).playbackRate).toBe(1);
  });

  it('ao sair de 100% monta um esticador por stem, sem preservar o tom no <audio>', async () => {
    const { engine, create, nodes, ctx, el } = await setup();
    engine.setSpeed(0.65);
    // Enquanto carrega, vale o nativo (preservando o tom).
    expect(el(0).playbackRate).toBe(0.65);
    await engaged(engine);
    expect(create).toHaveBeenCalledTimes(4);
    expect(nodes).toHaveLength(4);
    for (let i = 0; i < 4; i += 1) {
      const media = el(i) as FakeMedia & { preservesPitch?: boolean };
      expect(media.preservesPitch).toBe(false);
      expect(media.playbackRate).toBe(0.65);
      const source = ctx.sources[i];
      const stretch = nodes[i] as FakeStretch;
      expect(source?.outputs).toContain(stretch);
      const change = stretch.changes.at(-1);
      expect(change?.active).toBe(true);
      expect(change?.semitones).toBeCloseTo(pitchCompensation(0.65));
      expect(change?.output).toBeCloseTo(ctx.currentTime + LATENCY);
      // A saída do esticador vai ao ganho do stem (o mesmo que o caminho nativo alimentava).
      const gain = stretch.outputs[0] as FakeGain;
      expect(gain.gain.value).toBe(1);
    }
  });

  it('cada mudança de velocidade e cada correção de deriva reagendam o tom', async () => {
    const { engine, nodes, el } = await setup();
    engine.setSpeed(0.5);
    await engaged(engine);
    engine.setSpeed(1.35);
    for (const node of nodes) {
      expect(node.changes.at(-1)?.semitones).toBeCloseTo(pitchCompensation(1.35));
    }
    // Um stem adiantado leva a taxa corrigida (~2%): o tom compensa a taxa efetiva, não a base.
    engine.play();
    el(1).currentTime += 0.08;
    engine.resync();
    const rate = el(1).playbackRate;
    expect(rate).not.toBe(1.35);
    expect(nodes[1]?.changes.at(-1)?.semitones).toBeCloseTo(pitchCompensation(rate));
  });

  it('depois de engajado, voltar a 100% fica no esticador com 0 semitons (sem trocar o atraso)', async () => {
    const { engine, nodes } = await setup();
    engine.setSpeed(0.8);
    await engaged(engine);
    engine.setSpeed(1);
    expect(engine.stretching).toBe(true);
    expect(nodes[0]?.changes.at(-1)?.semitones).toBe(0);
  });

  it('o clique espera o atraso do esticador para cair na batida que se ouve', async () => {
    vi.useFakeTimers();
    const { engine, ctx, advance, nodes } = await setup();
    engine.setBeats(GRID);
    engine.setClickEnabled(true);
    engine.setSpeed(0.5);
    await vi.advanceTimersByTimeAsync(0);
    expect(nodes).toHaveLength(4);
    expect(engine.stretching).toBe(true);
    engine.play();
    for (let t = 0; t < 0.6; t += 0.05) {
      advance(0.05);
      vi.advanceTimersByTime(50);
    }
    // Batida em 0,5 s de música a 0,5×: 1,0 s de relógio, mais o atraso do ataque.
    const first = ctx.bursts.find((b) => !b.stopped);
    expect(first?.startedAt).toBeCloseTo(1.0 + STRETCH_ONSET_DELAY_S, 6);
  });

  it('a contagem de 1 compasso começa a música mais cedo pelo atraso', async () => {
    vi.useFakeTimers();
    const { engine, ctx, el, advance } = await setup();
    engine.setBeats(GRID);
    engine.setClickEnabled(true);
    engine.setCountIn(true);
    engine.setSpeed(1.5);
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.stretching).toBe(true);
    engine.play();
    expect(engine.countingIn).toBe(true);
    const gap = 0.5 / 1.5;
    const last = ctx.bursts[3]?.startedAt ?? 0;
    // Posição 0: a batida real 0,5 s cai 1 período depois do último clique, e o play sai
    // `STRETCH_ONSET_DELAY_S` antes disso (o ataque ouvido vem do esticador depois do play).
    const fireAt = last + gap - STRETCH_ONSET_DELAY_S - gap;
    let playedAt = NaN;
    engine.on('countin', (c) => {
      if (!c) playedAt = ctx.currentTime;
    });
    for (let t = 0; t < 3; t += 0.001) {
      advance(0.001);
      vi.advanceTimersByTime(1);
    }
    expect(engine.countingIn).toBe(false);
    expect(el(0).paused).toBe(false);
    expect(playedAt).toBeCloseTo(fireAt, 2);
    // O clique da batida real sai um período depois do último da contagem, com o atraso.
    const beat = ctx.bursts.find((b) => (b.startedAt ?? 0) > last && !b.stopped);
    expect(beat?.startedAt).toBeCloseTo(last + gap, 9);
  });

  it('sem AudioWorklet (fábrica devolve null) segue no nativo, uma tentativa só', async () => {
    const { engine, create, el } = await setup(() => Promise.resolve(null));
    engine.setSpeed(0.6);
    await vi.waitFor(() => {
      expect(create).toHaveBeenCalled();
    });
    await Promise.resolve();
    engine.setSpeed(0.7);
    expect(engine.stretching).toBe(false);
    expect(el(0).playbackRate).toBe(0.7);
    expect((el(0) as FakeMedia & { preservesPitch?: boolean }).preservesPitch).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('fábrica que quebra não derruba o player e solta o que já criou', async () => {
    const made: FakeStretch[] = [];
    let calls = 0;
    const { engine, el } = await setup(() => {
      calls += 1;
      if (calls === 3) return Promise.reject(new Error('worklet'));
      const node = new FakeStretch();
      made.push(node);
      return Promise.resolve(node as unknown as StretchNode);
    });
    engine.setSpeed(0.6);
    await vi.waitFor(() => {
      expect(made.every((n) => n.disconnected)).toBe(true);
    });
    expect(engine.stretching).toBe(false);
    expect(el(2).playbackRate).toBe(0.6);
  });

  it('no ambiente padrão (sem audioWorklet no contexto) usa o nativo', async () => {
    const audio = fakeAudio();
    const engine = new AudioEngine({ ...audio.options });
    const loading = engine.load(URLS, 60);
    for (const media of audio.media) media.loaded(60);
    await loading;
    engine.setSpeed(0.75);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.stretching).toBe(false);
    expect(audio.media[0]?.playbackRate).toBe(0.75);
  });

  it('dispose antes de o módulo carregar descarta os nós sem montar o grafo', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const made: FakeStretch[] = [];
    const { engine, ctx } = await setup(async () => {
      await gate;
      const node = new FakeStretch();
      made.push(node);
      return node as unknown as StretchNode;
    });
    engine.setSpeed(0.6);
    engine.dispose();
    release();
    await vi.waitFor(() => {
      expect(made).toHaveLength(4);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(made.every((n) => n.disconnected)).toBe(true);
    expect(ctx.sources.every((s) => made.every((m) => !s.outputs.includes(m)))).toBe(true);
  });

  it('dispose solta os esticadores', async () => {
    const { engine, nodes } = await setup();
    engine.setSpeed(0.6);
    await engaged(engine);
    engine.dispose();
    expect(nodes.every((n) => n.disconnected)).toBe(true);
  });

  it('na volta do loop, o clique da batida que o relógio já cruzou não é cortado', async () => {
    vi.useFakeTimers();
    const { engine, ctx, advance } = await setup();
    engine.setBeats({ times: [1.0, 4.95, 6.0], phase: 0 });
    engine.setClickEnabled(true);
    engine.setSpeed(1.5);
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.stretching).toBe(true);
    engine.setLoop(2, 5);
    engine.seek(4.5);
    engine.play();
    // O relógio chega ao B (5 s) e volta ao A; a batida em 4,95 já foi cruzada.
    for (let t = 0; t < 0.5; t += 0.025) {
      advance(0.025);
      vi.advanceTimersByTime(25);
    }
    expect(engine.getPosition()).toBeLessThan(3);
    const last = ctx.bursts.find((b) => b.startedAt !== null && b.startedAt > 0);
    expect(last).toBeDefined();
    expect(last?.stopped).toBe(false);
  });
});
