import {
  barsFor,
  durationText,
  outputChanged,
  outputProfiles,
  PRACTICE_STORAGE_KEY,
  readPracticeSettings,
  savePracticeLatency,
  setAudioOutput,
  stepDuration,
  switchMode,
  updatePracticeSettings,
  type Duration,
} from './settings';

const bars = (n: number): Duration => ({ mode: 'bars', bars: n, minutes: 2 });
const minutes = (m: number): Duration => ({ mode: 'minutes', bars: 4, minutes: m });

describe('duração', () => {
  it('em minutos, fecha no compasso: ⌈minutos × BPM ÷ 4⌉', () => {
    expect(barsFor(minutes(2), 82)).toBe(41);
    expect(barsFor(minutes(0.5), 90)).toBe(12);
    expect(barsFor(bars(4), 200)).toBe(4);
  });

  it('−/+ anda 30 s ou 1 compasso, dentro dos limites', () => {
    expect(stepDuration(minutes(2), 1).minutes).toBe(2.5);
    expect(stepDuration(minutes(0.5), -1).minutes).toBe(0.5);
    expect(stepDuration(bars(1), -1).bars).toBe(1);
    expect(stepDuration(bars(4), 1).bars).toBe(5);
  });

  it('trocar o modo leva o valor de agora', () => {
    expect(switchMode(bars(8), 'minutes', 60)).toMatchObject({ mode: 'minutes', minutes: 0.5 });
    expect(switchMode(bars(30), 'minutes', 60)).toMatchObject({ mode: 'minutes', minutes: 2 });
    expect(switchMode(minutes(2), 'bars', 82)).toMatchObject({ mode: 'bars', bars: 41 });
  });

  it('em palavras', () => {
    expect(durationText(bars(4))).toBe('4 compassos');
    expect(durationText(bars(1))).toBe('1 compasso');
    expect(durationText(minutes(1.5))).toBe('1:30 min');
  });
});

describe('preferências da Prática', () => {
  it('padrão: MIDI, clique ligado e 4 compassos', () => {
    expect(readPracticeSettings()).toEqual({
      input: 'midi',
      click: true,
      duration: { mode: 'bars', bars: 4, minutes: 2 },
      latency: {},
      audioOutput: 'speaker',
      midiOutputs: {},
    });
  });

  it('guarda neste aparelho e ignora o que não reconhece', () => {
    updatePracticeSettings({ input: 'microphone', duration: bars(8) });
    expect(readPracticeSettings()).toMatchObject({ input: 'microphone', duration: bars(8) });
    window.localStorage.setItem(
      PRACTICE_STORAGE_KEY,
      JSON.stringify({
        input: 'teclado',
        click: 'sim',
        duration: { mode: 'x', bars: -2 },
        latency: { midi: { ms: 'muito' }, microphone: 3 },
        audioOutput: 'fone',
        lastOutputMs: -4,
      }),
    );
    expect(readPracticeSettings()).toEqual({
      input: 'midi',
      click: true,
      duration: { mode: 'bars', bars: 4, minutes: 2 },
      latency: {},
      audioOutput: 'speaker',
      midiOutputs: {},
    });
  });

  it('guarda a latência medida de cada entrada (#294)', () => {
    const midi = { ms: 28, spread: 4.5, at: '2026-12-19T10:00:00.000Z' };
    updatePracticeSettings({ latency: { midi } });
    expect(readPracticeSettings().latency).toEqual({ midi });
  });

  it('saída do som e o aviso de troca desde a calibração (adendo de 19/12)', () => {
    updatePracticeSettings({ audioOutput: 'bluetooth' });
    expect(readPracticeSettings().audioOutput).toBe('bluetooth');
    // Calibrada no alto-falante (296 ms declarados): a calibração vale para a saída de agora.
    savePracticeLatency('midi', {
      ms: 30,
      spread: 6,
      at: '2026-12-19T10:00:00.000Z',
      outputMs: 296,
    });
    let s = readPracticeSettings();
    expect(s.latency.midi?.outputMs).toBe(296);
    expect(s.lastOutputMs).toBe(296);
    expect(outputChanged(s, 'midi')).toBe(false);
    // A tentativa seguinte saiu pelo Bluetooth (400 ms declarados): avisa.
    updatePracticeSettings({ lastOutputMs: 400 });
    s = readPracticeSettings();
    expect(outputChanged(s, 'midi')).toBe(true);
    // Uma oscilação pequena não é troca.
    updatePracticeSettings({ lastOutputMs: 310 });
    expect(outputChanged(readPracticeSettings(), 'midi')).toBe(false);
    // Calibração de antes desta versão (sem a saída guardada): não avisa.
    expect(outputChanged({ ...readPracticeSettings(), latency: {} }, 'midi')).toBe(false);
  });

  it('a calibração da bateria fica com a saída de agora; trocar a saída usa a dela', () => {
    savePracticeLatency('midi', {
      ms: 30,
      spread: 6,
      at: '2026-12-19T10:00:00.000Z',
      outputMs: 296,
    });
    setAudioOutput('bluetooth');
    // Sem calibrar no Bluetooth, a latência do alto-falante continua valendo (e o aviso pede).
    expect(readPracticeSettings().latency.midi?.ms).toBe(30);
    savePracticeLatency('midi', {
      ms: 95,
      spread: 9,
      at: '2026-12-19T11:00:00.000Z',
      outputMs: 400,
    });
    let s = readPracticeSettings();
    expect(s.midiOutputs.speaker?.outputMs).toBe(296);
    expect(s.midiOutputs.bluetooth?.outputMs).toBe(400);
    expect(outputProfiles(s)).toEqual({
      speaker: { outputMs: 296, latency: { ms: 30, spread: 6 } },
      bluetooth: { outputMs: 400, latency: { ms: 95, spread: 9 } },
    });
    setAudioOutput('speaker');
    s = readPracticeSettings();
    expect(s.audioOutput).toBe('speaker');
    expect(s.latency.midi?.ms).toBe(30);
  });

  it('a calibração de antes da detecção vale para a saída guardada', () => {
    window.localStorage.setItem(
      PRACTICE_STORAGE_KEY,
      JSON.stringify({
        audioOutput: 'bluetooth',
        latency: { midi: { ms: 90, spread: 8, at: '2026-12-19T10:00:00.000Z', outputMs: 400 } },
      }),
    );
    expect(readPracticeSettings().midiOutputs).toEqual({
      bluetooth: { ms: 90, spread: 8, at: '2026-12-19T10:00:00.000Z', outputMs: 400 },
    });
  });

  // Como a v1.36.3 gravou no aparelho, com nomes em português (#321).
  const LEGACY = {
    input: 'microfone',
    click: false,
    duration: { mode: 'bars', bars: 8, minutes: 2 },
    latency: {
      midi: { ms: 95, variacao: 9, at: '2026-12-19T11:00:00.000Z', saidaMs: 400 },
      microfone: { ms: 548, variacao: 0.6, at: '2026-12-20T10:00:00.000Z' },
    },
    mic: {
      latencia: 548,
      variacao: 0.6,
      clique: -31.5,
      toque: -22.4,
      vazamento: {
        clique: [-40, -41],
        cliqueForte: [-38, -39],
        toque: [-30, -31],
        acento: [-28, -29],
        enfeite: [-35, -36],
      },
      at: '2026-12-20T10:00:00.000Z',
    },
    audioOutput: 'bluetooth',
    midiOutputs: {
      speaker: { ms: 30, variacao: 6, at: '2026-12-19T10:00:00.000Z', saidaMs: 296 },
      bluetooth: { ms: 95, variacao: 9, at: '2026-12-19T11:00:00.000Z', saidaMs: 400 },
    },
    lastOutputMs: 398,
  };
  const CURRENT = {
    input: 'microphone',
    click: false,
    duration: { mode: 'bars', bars: 8, minutes: 2 },
    latency: {
      midi: { ms: 95, spread: 9, at: '2026-12-19T11:00:00.000Z', outputMs: 400 },
      microphone: { ms: 548, spread: 0.6, at: '2026-12-20T10:00:00.000Z' },
    },
    mic: {
      latency: 548,
      spread: 0.6,
      click: -31.5,
      tap: -22.4,
      leak: {
        click: [-40, -41],
        strongClick: [-38, -39],
        tap: [-30, -31],
        accent: [-28, -29],
        grace: [-35, -36],
      },
      at: '2026-12-20T10:00:00.000Z',
    },
    audioOutput: 'bluetooth',
    midiOutputs: {
      speaker: { ms: 30, spread: 6, at: '2026-12-19T10:00:00.000Z', outputMs: 296 },
      bluetooth: { ms: 95, spread: 9, at: '2026-12-19T11:00:00.000Z', outputMs: 400 },
    },
    lastOutputMs: 398,
  };

  it('lê o que foi gravado com os nomes antigos: a entrada e as calibrações ficam', () => {
    window.localStorage.setItem(PRACTICE_STORAGE_KEY, JSON.stringify(LEGACY));
    expect(readPracticeSettings()).toEqual(CURRENT);
  });

  it('a próxima gravação sai no formato novo, sem perder nada', () => {
    window.localStorage.setItem(PRACTICE_STORAGE_KEY, JSON.stringify(LEGACY));
    updatePracticeSettings({ click: true });
    const saved: unknown = JSON.parse(window.localStorage.getItem(PRACTICE_STORAGE_KEY) ?? '');
    expect(saved).toEqual({ ...CURRENT, click: true });
    expect(readPracticeSettings()).toEqual({ ...CURRENT, click: true });
  });
});
