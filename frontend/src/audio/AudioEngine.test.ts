import { fakeAudio, type FakeGain, type FakeMedia, type FakePanner } from '../test/audio';
import { AudioEngine } from './AudioEngine';
import { STEMS } from './stems';

const URLS = {
  vocals: '/v.mp3',
  drums: '/d.mp3',
  bass: '/b.mp3',
  other: '/o.mp3',
};

async function setup(duration = 180) {
  const audio = fakeAudio();
  const engine = new AudioEngine({ ...audio.options, tickMs: 25 });
  const loading = engine.load(URLS, duration);
  for (const el of audio.media) el.loaded(duration);
  await loading;
  const gain = (i: number) => audio.ctx.sources[i]?.outputs[0] as FakeGain;
  const panner = (i: number) => gain(i).outputs[0] as FakePanner;
  const el = (i: number) => audio.media[i] as FakeMedia;
  return { ...audio, engine, gain, panner, el };
}

const flush = () =>
  new Promise<void>((resolve) => {
    queueMicrotask(resolve);
  });

describe('AudioEngine', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('monta source → gain → pan → destino para cada stem', async () => {
    const { ctx, media, gain, panner } = await setup();
    expect(media).toHaveLength(STEMS.length);
    STEMS.forEach((stem, i) => {
      expect(panner(i).outputs[0]).toBe(ctx.destination);
      expect(media[i]?.src).toBe(URLS[stem]);
      expect(gain(i).gain.value).toBe(1);
    });
  });

  it('carrega, pega a duração dos metadados e fica pausado', async () => {
    const { engine } = await setup(200);
    expect(engine.state).toBe('paused');
    expect(engine.duration).toBe(200);
  });

  it('play retoma o contexto no gesto e toca os quatro; pause pausa todos', async () => {
    const { engine, ctx, media } = await setup();
    engine.play();
    expect(ctx.resumeCalls).toBe(1);
    expect(media.every((m) => !m.paused)).toBe(true);
    expect(engine.state).toBe('playing');
    engine.pause();
    expect(media.every((m) => m.paused)).toBe(true);
    await flush();
    expect(engine.state).toBe('paused');
  });

  it('não confunde a própria pausa com uma pausa de fora', async () => {
    const { engine, media } = await setup();
    engine.play();
    engine.pause();
    engine.play();
    await flush();
    expect(engine.state).toBe('playing');
    expect(media.every((m) => !m.paused)).toBe(true);
  });

  it('pausa tudo se um stem for pausado de fora (foco de áudio)', async () => {
    const { engine, media, el } = await setup();
    engine.play();
    el(2).pause();
    await flush();
    expect(engine.state).toBe('paused');
    expect(media.every((m) => m.paused)).toBe(true);
  });

  it('aplica volume, pan, mute e solo como o mixdown', async () => {
    const { engine, gain, panner } = await setup();
    engine.setControl('vocals', { volume: 50, pan: -0.3 });
    expect(gain(0).gain.value).toBe(0.5);
    expect(panner(0).pan.value).toBe(-0.3);
    engine.setControl('drums', { solo: true });
    expect(STEMS.map((_, i) => gain(i).gain.value)).toEqual([0, 1, 0, 0]);
    engine.setControl('drums', { mute: true });
    expect(STEMS.map((_, i) => gain(i).gain.value)).toEqual([0.5, 0, 1, 1]);
  });

  it('corrige drift pequeno pela velocidade e grande com seek', async () => {
    const { engine, media, el } = await setup();
    engine.play();
    for (const m of media) m.currentTime = 10;
    el(1).currentTime = 10.05;
    el(3).currentTime = 10.4;
    const stats = engine.resync();
    expect(stats.drift.drums).toBeCloseTo(0.025);
    expect(el(1).playbackRate).toBe(1);
    expect(el(3).currentTime).toBeCloseTo(10.025);
    expect(stats.seekCorrections).toBe(1);
    expect(stats.spread).toBeCloseTo(0.4);

    el(1).currentTime = 10.1;
    el(3).currentTime = 10;
    expect(engine.resync().rateCorrections).toBe(1);
    expect(el(1).playbackRate).toBeLessThan(1);
  });

  it('volta para A ao passar do B', async () => {
    vi.useFakeTimers();
    const { engine, media, advance } = await setup();
    expect(engine.setLoop(12, 10)).toEqual({ a: 10, b: 12 });
    engine.seek(11.9);
    engine.play();
    advance(0.2);
    vi.advanceTimersByTime(30);
    expect(engine.getPosition()).toBeCloseTo(10);
    expect(media.every((m) => Math.abs(m.currentTime - 10) < 1e-9)).toBe(true);
  });

  it('play com o cursor depois do B toca a partir dele (não volta ao A)', async () => {
    vi.useFakeTimers();
    const { engine, advance } = await setup();
    engine.setLoop(10, 12);
    engine.seek(30);
    engine.play();
    advance(0.2);
    vi.advanceTimersByTime(30);
    expect(engine.getPosition()).toBeCloseTo(30.2);
  });

  it('o B gravado logo atrás do cursor (arredondado) volta ao A no próximo tick', async () => {
    vi.useFakeTimers();
    const { engine, advance } = await setup();
    engine.setLoop(10, 30);
    engine.seek(40);
    engine.play();
    advance(0.04);
    vi.advanceTimersByTime(30);
    engine.setLoop(10, 40);
    advance(0.05);
    vi.advanceTimersByTime(30);
    expect(engine.getPosition()).toBeCloseTo(10);
  });

  it('antes do A, toca até entrar no trecho e então fica nele', async () => {
    vi.useFakeTimers();
    const { engine, advance } = await setup();
    engine.setLoop(10, 12);
    engine.seek(9.9);
    engine.play();
    advance(0.2);
    vi.advanceTimersByTime(30);
    expect(engine.getPosition()).toBeCloseTo(10.1);
    advance(1.95);
    vi.advanceTimersByTime(30);
    expect(engine.getPosition()).toBeCloseTo(10);
  });

  it('com o loop ligado e o cursor depois do B, o fim da música volta ao A', async () => {
    vi.useFakeTimers();
    const { engine, advance } = await setup(100);
    const ended = vi.fn();
    engine.on('ended', ended);
    engine.setLoop(10, 12);
    engine.seek(99.9);
    engine.play();
    advance(0.2);
    vi.advanceTimersByTime(30);
    expect(ended).not.toHaveBeenCalled();
    expect(engine.state).toBe('playing');
    expect(engine.getPosition()).toBeCloseTo(10);
  });

  it('para todos quando um stem trava e retoma alinhado no mais atrasado', async () => {
    const { engine, media, el } = await setup();
    engine.play();
    media.forEach((m, i) => {
      m.currentTime = i === 2 ? 5 : 5.2;
    });
    el(2).readyState = 2;
    el(2).fire('waiting');
    expect(engine.state).toBe('buffering');
    expect(media.every((m) => m.paused)).toBe(true);
    await flush();
    el(2).readyState = 4;
    el(2).fire('canplay');
    expect(engine.state).toBe('playing');
    expect(media.every((m) => m.currentTime === 5 && !m.paused)).toBe(true);
    expect(engine.stats.stalls).toBe(1);
    await flush();
    expect(engine.state).toBe('playing');
  });

  it('com loop até o fim, um stem que acaba volta para A em vez de parar', async () => {
    const { engine, media, el } = await setup(100);
    const ended = vi.fn();
    engine.on('ended', ended);
    engine.setLoop(90, 100);
    engine.seek(99.9);
    engine.play();
    el(1).paused = true;
    el(1).ended = true;
    el(1).fire('ended');
    expect(ended).not.toHaveBeenCalled();
    expect(engine.state).toBe('playing');
    expect(engine.getPosition()).toBeCloseTo(90);
    expect(media.every((m) => m.currentTime === 90 && !m.paused)).toBe(true);
  });

  it('waiting causado por seek pausa até carregar, mas não conta como travada', async () => {
    const { engine, el } = await setup();
    engine.play();
    el(0).seeking = true;
    el(0).readyState = 1;
    el(0).fire('waiting');
    expect(engine.state).toBe('buffering');
    expect(engine.stats.stalls).toBe(0);
  });

  it('emite ended e para no fim', async () => {
    const { engine, el } = await setup(100);
    const ended = vi.fn();
    engine.on('ended', ended);
    engine.play();
    el(0).ended = true;
    el(0).fire('ended');
    expect(ended).toHaveBeenCalledOnce();
    expect(engine.state).toBe('paused');
    expect(engine.getPosition()).toBe(100);
  });

  it('ao voltar para a aba, retoma o contexto e mede o drift', async () => {
    const { engine, ctx } = await setup();
    engine.play();
    ctx.state = 'suspended';
    const stats = vi.fn();
    engine.on('stats', stats);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ctx.state).toBe('running');
    expect(stats).toHaveBeenCalledOnce();
  });

  it('dispose solta os stems e fecha o contexto', async () => {
    const { engine, ctx, media } = await setup();
    engine.play();
    engine.dispose();
    expect(ctx.state).toBe('closed');
    expect(media.every((m) => m.src === '' && m.paused)).toBe(true);
    expect(ctx.sources.every((s) => s.disconnected)).toBe(true);
  });

  describe('velocidade de treino (#212)', () => {
    it('abre em 100%, com o tom preservado', async () => {
      const { engine, media } = await setup();
      expect(engine.speed).toBe(1);
      expect(media.every((m) => m.playbackRate === 1)).toBe(true);
      expect(media.every((m) => (m as unknown as { preservesPitch: boolean }).preservesPitch)).toBe(
        true,
      );
    });

    it('muda a taxa dos quatro stems de uma vez e avisa', async () => {
      const { engine, media } = await setup();
      const heard = vi.fn();
      engine.on('speed', heard);
      engine.setSpeed(0.8);
      expect(engine.speed).toBe(0.8);
      expect(media.map((m) => m.playbackRate)).toEqual([0.8, 0.8, 0.8, 0.8]);
      expect(heard).toHaveBeenCalledWith(0.8);
      engine.setSpeed(0.8);
      expect(heard).toHaveBeenCalledTimes(1);
    });

    it('limita a 50%–150%', async () => {
      const { engine } = await setup();
      engine.setSpeed(3);
      expect(engine.speed).toBe(1.5);
      engine.setSpeed(0.1);
      expect(engine.speed).toBe(0.5);
    });

    it('o relógio mestre anda na velocidade, sem salto ao mudar', async () => {
      const { engine, advance } = await setup();
      engine.seek(10);
      engine.play();
      advance(2);
      expect(engine.getPosition()).toBeCloseTo(12);
      engine.setSpeed(0.5);
      expect(engine.getPosition()).toBeCloseTo(12);
      advance(2);
      expect(engine.getPosition()).toBeCloseTo(13);
      engine.setSpeed(1.5);
      advance(2);
      expect(engine.getPosition()).toBeCloseTo(16);
    });

    it('a velocidade sobrevive a pausa, play, seek e buffering', async () => {
      const { engine, media, el } = await setup();
      engine.setSpeed(0.75);
      engine.play();
      expect(media.every((m) => m.playbackRate === 0.75)).toBe(true);
      engine.pause();
      expect(media.every((m) => m.playbackRate === 0.75)).toBe(true);
      engine.play();
      engine.seek(30);
      expect(media.every((m) => m.playbackRate === 0.75)).toBe(true);
      el(1).readyState = 2;
      el(1).fire('waiting');
      await flush();
      el(1).readyState = 4;
      el(1).fire('canplay');
      expect(engine.state).toBe('playing');
      expect(media.every((m) => m.playbackRate === 0.75)).toBe(true);
    });

    it('a volta do loop não zera a velocidade', async () => {
      vi.useFakeTimers();
      const { engine, media, advance } = await setup();
      engine.setSpeed(1.25);
      engine.setLoop(12, 10);
      engine.seek(11.9);
      engine.play();
      advance(0.1);
      vi.advanceTimersByTime(30);
      expect(engine.getPosition()).toBeCloseTo(10, 0);
      expect(media.every((m) => m.playbackRate === 1.25)).toBe(true);
      expect(engine.speed).toBe(1.25);
    });

    describe('subir aos poucos (#213)', () => {
      const ramp = { bpm: 120, start: 100, step: 6, end: 120 };

      /** Deixa uma volta do loop (10–12 s) acabar e o laço de controle notar. */
      const lap = (advance: (s: number) => void) => {
        advance(2.5);
        vi.advanceTimersByTime(30);
      };

      it('sobe um passo a cada volta e para no alvo', async () => {
        vi.useFakeTimers();
        const { engine, media, advance } = await setup();
        engine.setLoop(10, 12);
        engine.setRamp(ramp);
        engine.setSpeed(100 / 120);
        engine.seek(10);
        engine.play();
        const bpms: number[] = [];
        for (let i = 0; i < 6; i += 1) {
          lap(advance);
          bpms.push(Math.round(engine.speed * 120));
        }
        expect(bpms).toEqual([106, 112, 118, 120, 120, 120]);
        expect(media.every((m) => Math.abs(m.playbackRate - 1) < 1e-9)).toBe(true);
        // Chegou no original: a rampa acaba sozinha (#249).
        expect(engine.ramp).toBeNull();
      });

      it('troca a velocidade na virada: o cursor volta ao A e o relógio segue na taxa nova', async () => {
        vi.useFakeTimers();
        const { engine, advance } = await setup();
        engine.setLoop(10, 12);
        engine.setRamp(ramp);
        engine.setSpeed(100 / 120);
        engine.seek(10);
        engine.play();
        lap(advance);
        expect(engine.getPosition()).toBeCloseTo(10);
        advance(1);
        expect(engine.getPosition()).toBeCloseTo(10 + 106 / 120);
      });

      it('sem a rampa, a volta não mexe na velocidade', async () => {
        vi.useFakeTimers();
        const { engine, advance } = await setup();
        engine.setLoop(10, 12);
        engine.setSpeed(0.9);
        engine.seek(10);
        engine.play();
        lap(advance);
        lap(advance);
        expect(engine.speed).toBe(0.9);
      });

      it('desligar o loop desliga a rampa e mantém a velocidade', async () => {
        vi.useFakeTimers();
        const { engine, advance } = await setup();
        const heard = vi.fn();
        engine.on('ramp', heard);
        engine.setLoop(10, 12);
        engine.setRamp(ramp);
        engine.setSpeed(100 / 120);
        engine.seek(10);
        engine.play();
        lap(advance);
        const now = engine.speed;
        engine.setLoop(null, null);
        expect(engine.ramp).toBeNull();
        expect(heard).toHaveBeenLastCalledWith(null);
        expect(engine.speed).toBe(now);
        engine.setLoop(10, 12);
        lap(advance);
        expect(engine.speed).toBe(now);
      });

      it('sem loop a rampa não liga', async () => {
        const { engine } = await setup();
        engine.setRamp(ramp);
        expect(engine.ramp).toBeNull();
      });

      it('avisa quando o loop liga e desliga (e só quando muda)', async () => {
        const { engine } = await setup();
        const heard = vi.fn();
        engine.on('loop', heard);
        engine.setLoop(10, 12);
        engine.setLoop(10, 12);
        engine.setLoop(null, null);
        expect(heard.mock.calls).toEqual([[{ a: 10, b: 12 }], [null]]);
      });

      it('pausar não conta volta', async () => {
        vi.useFakeTimers();
        const { engine, advance } = await setup();
        engine.setLoop(10, 12);
        engine.setRamp(ramp);
        engine.setSpeed(100 / 120);
        engine.seek(10);
        engine.play();
        engine.pause();
        advance(5);
        vi.advanceTimersByTime(100);
        expect(Math.round(engine.speed * 120)).toBe(100);
      });
    });

    it('a correção de deriva parte da velocidade (±2% dela) e volta a ela', async () => {
      const { engine, media, el } = await setup();
      engine.setSpeed(0.5);
      engine.play();
      for (const m of media) m.currentTime = 10;
      el(1).currentTime = 10.1;
      expect(engine.resync().rateCorrections).toBe(1);
      expect(el(1).playbackRate).toBeCloseTo(0.5 * 0.98);
      expect(el(0).playbackRate).toBe(0.5);

      el(1).currentTime = 10;
      engine.resync();
      expect(el(1).playbackRate).toBe(0.5);
    });

    it('um seek de correção deixa o stem na velocidade, não em 100%', async () => {
      const { engine, media, el } = await setup();
      engine.setSpeed(1.5);
      engine.play();
      for (const m of media) m.currentTime = 10;
      el(3).currentTime = 11;
      engine.resync();
      expect(el(3).playbackRate).toBe(1.5);
    });

    it('mudar a velocidade tocando já mede o desvio dos quatro', async () => {
      const { engine, media, el } = await setup();
      engine.play();
      for (const m of media) m.currentTime = 10;
      el(2).currentTime = 11;
      engine.setSpeed(0.9);
      expect(engine.stats.seekCorrections).toBe(1);
    });
  });
});
