import {
  barsFor,
  durationText,
  PRACTICE_STORAGE_KEY,
  readPracticeSettings,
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
    });
  });

  it('guarda neste aparelho e ignora o que não reconhece', () => {
    updatePracticeSettings({ input: 'microfone', duration: bars(8) });
    expect(readPracticeSettings()).toMatchObject({ input: 'microfone', duration: bars(8) });
    window.localStorage.setItem(
      PRACTICE_STORAGE_KEY,
      JSON.stringify({
        input: 'teclado',
        click: 'sim',
        duration: { mode: 'x', bars: -2 },
        latency: { midi: { ms: 'muito' }, microfone: 3 },
      }),
    );
    expect(readPracticeSettings()).toEqual({
      input: 'midi',
      click: true,
      duration: { mode: 'bars', bars: 4, minutes: 2 },
      latency: {},
    });
  });

  it('guarda a latência medida de cada entrada (#294)', () => {
    const midi = { ms: 28, variacao: 4.5, at: '2026-12-19T10:00:00.000Z' };
    updatePracticeSettings({ latency: { midi } });
    expect(readPracticeSettings().latency).toEqual({ midi });
  });
});
