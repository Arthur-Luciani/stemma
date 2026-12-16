import {
  beatPeriodAt,
  beatSlotAt,
  firstBeatAfter,
  isDownbeat,
  nearestBeatIndex,
  wrapBeat,
} from './beats';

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

  it('o ajuste do Tempo 1 desloca o acento, também com negativos', () => {
    expect(isDownbeat(1, 1, 0)).toBe(true);
    expect(isDownbeat(1, 1, 2)).toBe(false);
    expect(isDownbeat(3, 1, 2)).toBe(true);
    expect(isDownbeat(7, 1, 2)).toBe(true);
    expect(isDownbeat(-1, 1, 2)).toBe(true);
    expect(isDownbeat(0, 3, 1)).toBe(true);
    expect(wrapBeat(-1)).toBe(3);
    expect(wrapBeat(4)).toBe(0);
  });

  it('acha a batida mais próxima da posição', () => {
    expect(nearestBeatIndex(times, 0.2)).toBe(0);
    expect(nearestBeatIndex(times, 0.7)).toBe(0);
    expect(nearestBeatIndex(times, 0.8)).toBe(1);
    expect(nearestBeatIndex(times, 99)).toBe(times.length - 1);
    expect(nearestBeatIndex([], 1)).toBeNull();
  });

  it('a batida que soa é a última que a música passou, contada da fase medida', () => {
    const grid = { times, phase: 1, offset: 2 };
    // O ajuste do Tempo 1 não mexe nas teclas: elas seguem a fase medida.
    expect(beatSlotAt(grid, 0.6)).toBe(3);
    expect(beatSlotAt(grid, 1.1)).toBe(0);
    expect(beatSlotAt(grid, 1.6)).toBe(1);
    expect(beatSlotAt(grid, 99)).toBeNull();
  });

  it('antes da primeira batida e sem batidas, nenhuma soa', () => {
    expect(beatSlotAt({ times, phase: 0 }, 0.1)).toBeNull();
    expect(beatSlotAt({ times: [], phase: 0 }, 1)).toBeNull();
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
