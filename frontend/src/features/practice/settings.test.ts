import {
  barsFor,
  durationText,
  forgetCalibration,
  PRACTICE_STORAGE_KEY,
  readPracticeSettings,
  resetPracticeSettingsCache,
  saveDrumCalibration,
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
      drums: {},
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
        drums: { 'TD-07': { delay: 'muito' }, Outra: 3 },
        mic: 3,
      }),
    );
    expect(readPracticeSettings()).toEqual({
      input: 'midi',
      click: true,
      duration: { mode: 'bars', bars: 4, minutes: 2 },
      drums: {},
    });
  });

  const TD07 = {
    id: 'c1',
    delay: 42,
    spread: 5.5,
    at: '2026-12-22T21:00:00.000Z',
    profile: 'td07',
    tapOn: 'click' as const,
  };
  const MIC = {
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
    calibration: { id: 'c2', delay: 548, spread: 3, at: '2026-12-22T21:10:00.000Z' },
  };

  /** Lê de novo do aparelho, como ao abrir o app. */
  const reopen = () => {
    resetPracticeSettingsCache();
    return readPracticeSettings();
  };

  it('guarda uma calibração por bateria e a do microfone (#334)', () => {
    const other = { ...TD07, id: 'c3', delay: 30 };
    saveDrumCalibration('TD-07', TD07);
    saveDrumCalibration('TD-07 da escola', other);
    updatePracticeSettings({ mic: MIC });
    expect(reopen()).toMatchObject({
      drums: { 'TD-07': TD07, 'TD-07 da escola': other },
      mic: MIC,
    });
  });

  it('esquece a calibração que o PC não aceita mais, e só ela', () => {
    saveDrumCalibration('TD-07', TD07);
    saveDrumCalibration('Outra', { ...TD07, id: 'c3' });
    updatePracticeSettings({ mic: MIC });
    forgetCalibration('c1');
    expect(Object.keys(reopen().drums)).toEqual(['Outra']);
    expect(readPracticeSettings().mic).toEqual(MIC);
    forgetCalibration('c2');
    expect(reopen().mic).toBeUndefined();
  });

  it('a da bateria feita batendo entre os cliques não vale mais (#349)', () => {
    const { tapOn, ...old } = TD07;
    window.localStorage.setItem(
      PRACTICE_STORAGE_KEY,
      JSON.stringify({ drums: { 'TD-07': old, Nova: { ...old, tapOn } }, mic: MIC }),
    );
    expect(Object.keys(reopen().drums)).toEqual(['Nova']);
    expect(readPracticeSettings().mic).toEqual(MIC);
  });

  it('uma calibração incompleta não vale', () => {
    window.localStorage.setItem(
      PRACTICE_STORAGE_KEY,
      JSON.stringify({
        drums: { 'TD-07': { ...TD07, id: undefined }, Outra: { ...TD07, profile: 3 } },
        mic: { ...MIC, leak: { click: [] } },
      }),
    );
    const { drums, mic } = readPracticeSettings();
    expect(drums).toEqual({});
    expect(mic).toBeUndefined();
  });

  it.each([
    // Como a v1.36.3 gravou, com nomes em português (#321).
    [
      'v1.36',
      {
        input: 'microfone',
        latency: { midi: { ms: 95, variacao: 9, at: '2026-12-19T11:00:00.000Z', saidaMs: 400 } },
        mic: { latencia: 548, variacao: 0.6, clique: -31.5, toque: -22.4, vazamento: {} },
        audioOutput: 'bluetooth',
        lastOutputMs: 398,
      },
    ],
    // Como a branch do épico gravou até a #333.
    [
      '#333',
      {
        input: 'microphone',
        latency: { midi: { ms: 95, spread: 9, at: '2026-12-19T11:00:00.000Z' } },
        mic: { ...MIC, calibration: undefined, at: '2026-12-20T10:00:00.000Z' },
      },
    ],
  ])('o que a %s guardou: as escolhas ficam, e as calibrações do celular somem', (_, old) => {
    const duration = { mode: 'bars', bars: 8, minutes: 2 };
    window.localStorage.setItem(
      PRACTICE_STORAGE_KEY,
      JSON.stringify({ click: false, duration, ...old }),
    );
    const current = { input: 'microphone', click: false, duration, drums: {} };
    expect(readPracticeSettings()).toEqual(current);
    updatePracticeSettings({ click: true });
    const saved: unknown = JSON.parse(window.localStorage.getItem(PRACTICE_STORAGE_KEY) ?? '');
    expect(saved).toEqual({ ...current, click: true });
  });
});
