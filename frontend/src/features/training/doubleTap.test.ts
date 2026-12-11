import { DoubleTapDetector, DOUBLE_TAP_MS, DOUBLE_TAP_PX, isDoubleTap } from './doubleTap';

const tap = (time: number, x = 100, y = 20) => ({ time, x, y });

describe('isDoubleTap', () => {
  it('dois toques rápidos no mesmo ponto são um duplo', () => {
    expect(isDoubleTap(tap(1000), tap(1200))).toBe(true);
    expect(isDoubleTap(tap(1000), tap(1000 + DOUBLE_TAP_MS))).toBe(true);
  });

  it('devagar demais não é duplo', () => {
    expect(isDoubleTap(tap(1000), tap(1000 + DOUBLE_TAP_MS + 1))).toBe(false);
  });

  it('longe demais não é duplo (são dois ajustes)', () => {
    expect(isDoubleTap(tap(1000, 100), tap(1100, 100 + DOUBLE_TAP_PX))).toBe(true);
    expect(isDoubleTap(tap(1000, 100), tap(1100, 100 + DOUBLE_TAP_PX + 1))).toBe(false);
    expect(isDoubleTap(tap(1000, 100, 0), tap(1100, 100, 60))).toBe(false);
  });

  it('o primeiro toque nunca é duplo, nem com o relógio voltando', () => {
    expect(isDoubleTap(null, tap(1000))).toBe(false);
    expect(isDoubleTap(tap(2000), tap(1900))).toBe(false);
  });
});

describe('DoubleTapDetector', () => {
  it('o segundo toque fecha o duplo e o terceiro começa de novo', () => {
    const detector = new DoubleTapDetector();
    expect(detector.tap(tap(1000))).toBe(false);
    expect(detector.tap(tap(1150))).toBe(true);
    expect(detector.tap(tap(1300))).toBe(false);
    expect(detector.tap(tap(1450))).toBe(true);
  });

  it('um toque lento vira o novo primeiro toque', () => {
    const detector = new DoubleTapDetector();
    detector.tap(tap(1000));
    expect(detector.tap(tap(2000))).toBe(false);
    expect(detector.tap(tap(2100))).toBe(true);
  });

  it('um arrasto longe entre os toques os separa', () => {
    const detector = new DoubleTapDetector();
    detector.tap(tap(1000, 50));
    expect(detector.tap(tap(1100, 300))).toBe(false);
  });

  it('reset esquece o toque guardado', () => {
    const detector = new DoubleTapDetector();
    detector.tap(tap(1000));
    detector.reset();
    expect(detector.tap(tap(1100))).toBe(false);
  });
});
