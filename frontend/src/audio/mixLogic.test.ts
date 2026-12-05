import {
  DEFAULT_RESYNC,
  effectiveGains,
  lockToLoop,
  normalizeLoop,
  resyncAction,
  shouldWrapLoop,
  type StemControl,
} from './mixLogic';

const base: StemControl = { volume: 100, pan: 0, mute: false, solo: false };
const mix = (over: Partial<Record<'v' | 'd', Partial<StemControl>>> = {}) => ({
  v: { ...base, ...over.v },
  d: { ...base, ...over.d },
});

describe('effectiveGains', () => {
  it('usa volume/100 sem mute nem solo', () => {
    expect(effectiveGains(mix({ v: { volume: 50 } }))).toEqual({ v: 0.5, d: 1 });
  });

  it('mute tira o stem', () => {
    expect(effectiveGains(mix({ d: { mute: true } }))).toEqual({ v: 1, d: 0 });
  });

  it('com solo, só os solados tocam', () => {
    expect(effectiveGains(mix({ v: { solo: true } }))).toEqual({ v: 1, d: 0 });
  });

  it('solado e mudo não conta como solo', () => {
    expect(effectiveGains(mix({ v: { solo: true, mute: true } }))).toEqual({ v: 0, d: 1 });
  });
});

describe('loop', () => {
  it('ordena e limita à duração', () => {
    expect(normalizeLoop(30, 10, 20)).toEqual({ a: 10, b: 20 });
  });

  it('descarta loop incompleto ou curto demais', () => {
    expect(normalizeLoop(null, 5, 20)).toBeNull();
    expect(normalizeLoop(5, 5.05, 20)).toBeNull();
  });

  it('volta para A ao chegar no B', () => {
    const loop = { a: 1, b: 2 };
    expect(shouldWrapLoop(1.9, 1.99, loop)).toBe(false);
    expect(shouldWrapLoop(1.99, 2, loop)).toBe(true);
    expect(shouldWrapLoop(4.9, 5, null)).toBe(false);
  });

  it('vindo de antes do A, também volta ao cruzar o B', () => {
    expect(shouldWrapLoop(0.5, 2.01, { a: 1, b: 2 })).toBe(true);
  });

  it('começando depois do B, segue tocando (play a partir do cursor)', () => {
    const loop = { a: 1, b: 2 };
    expect(shouldWrapLoop(3, 3.025, loop)).toBe(false);
    expect(shouldWrapLoop(2, 2.025, loop)).toBe(false);
  });
});

describe('lockToLoop', () => {
  const loop = { a: 10, b: 20 };
  it('dentro do trecho, fica onde está', () => {
    expect(lockToLoop(12.34, loop)).toEqual({ position: 12.34, outside: false });
    expect(lockToLoop(10, loop)).toEqual({ position: 10, outside: false });
  });
  it('antes do A, vai para o A', () => {
    expect(lockToLoop(3, loop)).toEqual({ position: 10, outside: true });
  });
  it('depois do B (ou no B), vai para B − 0,1', () => {
    expect(lockToLoop(20, loop)).toEqual({ position: 19.9, outside: true });
    expect(lockToLoop(55, loop)).toEqual({ position: 19.9, outside: true });
  });
  it('sem loop, nada muda', () => {
    expect(lockToLoop(55, null)).toEqual({ position: 55, outside: false });
  });
});

describe('resyncAction', () => {
  it('não mexe abaixo do limiar', () => {
    expect(resyncAction(0.02, false)).toEqual({ kind: 'none' });
  });

  it('corrige pela velocidade entre o limiar e o máximo', () => {
    expect(resyncAction(0.05, false)).toEqual({ kind: 'rate', rate: 1 - DEFAULT_RESYNC.rateDelta });
    expect(resyncAction(-0.05, false)).toEqual({
      kind: 'rate',
      rate: 1 + DEFAULT_RESYNC.rateDelta,
    });
  });

  it('continua corrigindo até assentar e então volta a 1', () => {
    expect(resyncAction(0.02, true).kind).toBe('rate');
    expect(resyncAction(0.005, true)).toEqual({ kind: 'rate', rate: 1 });
  });

  it('faz seek acima do máximo', () => {
    expect(resyncAction(0.3, false)).toEqual({ kind: 'seek' });
  });
});
