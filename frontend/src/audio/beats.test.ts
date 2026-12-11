import { beatPeriodAt, firstBeatAfter, isDownbeat } from './beats';

describe('batidas', () => {
  const times = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0];

  it('firstBeatAfter acha a primeira batida estritamente depois', () => {
    expect(firstBeatAfter(times, 0)).toBe(0);
    expect(firstBeatAfter(times, 0.5)).toBe(1);
    expect(firstBeatAfter(times, 0.99)).toBe(1);
    expect(firstBeatAfter(times, 3.0)).toBe(times.length);
    expect(firstBeatAfter([], 1)).toBe(0);
  });

  it('o acento cai de 4 em 4 a partir da fase, também para trás', () => {
    expect(isDownbeat(1, 1)).toBe(true);
    expect(isDownbeat(5, 1)).toBe(true);
    expect(isDownbeat(0, 1)).toBe(false);
    expect(isDownbeat(-3, 1)).toBe(true);
    expect([2, 3, 4].some((i) => isDownbeat(i, 1))).toBe(false);
  });

  it('o período é o das batidas ao redor, não um BPM global', () => {
    // A música acelera: 0,5 s no começo, 0,4 s depois.
    const accel = [0, 0.5, 1.0, 1.5, 2.0, 2.4, 2.8, 3.2, 3.6, 4.0];
    expect(beatPeriodAt(accel, 0.7)).toBeCloseTo(0.5);
    expect(beatPeriodAt(accel, 3.5)).toBeCloseTo(0.4);
  });

  it('sem batidas suficientes não há período', () => {
    expect(beatPeriodAt([], 1)).toBeNull();
    expect(beatPeriodAt([1], 1)).toBeNull();
    expect(beatPeriodAt([1, 2], 5)).toBeCloseTo(1);
  });
});
