import {
  beatPeriodAt,
  downbeatOffsetAt,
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

  it('"Aqui" devolve o ajuste que faz da batida mais próxima o Tempo 1', () => {
    const grid = { times, phase: 1 };
    // Perto da batida 4 (2,5 s): fase 1 → ajuste 3.
    expect(downbeatOffsetAt(grid, 2.55)).toBe(3);
    // Na batida da própria fase: 0.
    expect(downbeatOffsetAt(grid, 1.02)).toBe(0);
    // Antes da fase (batida 0): (0 − 1) mod 4 = 3.
    expect(downbeatOffsetAt(grid, 0.4)).toBe(3);
    // Aplicado, a batida marcada abre o compasso.
    const offset = downbeatOffsetAt(grid, 2.55) ?? 0;
    expect(isDownbeat(4, grid.phase, offset)).toBe(true);
    expect(downbeatOffsetAt({ times: [], phase: 0 }, 1)).toBeNull();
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
