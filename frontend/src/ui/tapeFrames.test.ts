import type { Stem } from '../api/types';
import type { Rgb } from './ledGrid';
import { DEFAULT_PALETTE as P } from './panelFrames';
import { DRAIN_TICKS, TAPE_OFF_TICKS, noiseHeight, tapeFrame, type TapeInput } from './tapeFrames';
import { waveColumns } from './waveGrid';

const STEMS: Record<Stem, Rgb> = {
  vocals: [108, 184, 240],
  drums: [224, 122, 79],
  bass: [63, 184, 150],
  other: [201, 139, 208],
};
const COLS = 20;
const ROWS = 8;
const energy = Array.from({ length: 40 }, (_, i) => 0.3 + 0.6 * Math.abs(Math.sin(i / 3)));
const input = (over: Partial<TapeInput>): TapeInput => ({
  cols: COLS,
  rows: ROWS,
  shape: waveColumns({ mode: 'stack', energy }, COLS, ROWS),
  stage: 'separation',
  down: 1,
  sep: 0.5,
  resolve: 1,
  tick: 0,
  amp: 0.5,
  still: true,
  palette: P,
  stems: STEMS,
  ...over,
});
/** A coluna `c`, de baixo para cima. */
const column = (frame: readonly Rgb[], c: number) =>
  Array.from({ length: ROWS }, (_, k) => frame[(ROWS - 1 - k) * COLS + c]);
const lit = (frame: readonly Rgb[], c: number) => column(frame, c).filter((x) => x !== P.off);

describe('fita da espera', () => {
  it('fila: apagada; conectando: só o primeiro LED', () => {
    expect(tapeFrame(input({ stage: 'queued' })).every((c) => c === P.off)).toBe(true);
    const connecting = tapeFrame(input({ stage: 'download', moment: 'connecting', down: 0 }));
    expect(connecting.filter((c) => c !== P.off)).toHaveLength(1);
    expect(column(connecting, 0)[0]).toBe(P.lit);
  });

  it('chegando: só as colunas baixadas, com altura de ruído (sem a forma)', () => {
    const frame = tapeFrame(input({ stage: 'download', moment: 'arriving', down: 0.5 }));
    expect(lit(frame, 9)).toHaveLength(noiseHeight(9, ROWS));
    expect(lit(frame, 10)).toHaveLength(0);
  });

  it('separando: o já separado aceso, o resto fraco, na forma da música', () => {
    const frame = tapeFrame(input({ sep: 0.5, still: true }));
    const shape = waveColumns({ mode: 'stack', energy }, COLS, ROWS);
    expect(lit(frame, 3)).toHaveLength(shape[3]?.filter((c) => c !== null).length ?? 0);
    expect(column(frame, 3)[0]).toBe(P.lit);
    expect(column(frame, 15)[0]).toBe(P.dim);
  });

  it('a cabeça brilha mais com mais energia', () => {
    const calm = column(tapeFrame(input({ amp: 0 })), 10)[0];
    const loud = column(tapeFrame(input({ amp: 1 })), 10)[0];
    expect(loud?.[2] ?? 0).toBeGreaterThan(calm?.[2] ?? 0);
  });

  it('stems gravados pintam só a parte deles (os outros no neutro)', () => {
    const shape = waveColumns(
      { mode: 'stack', energy, peaks: { vocals: energy.map(() => 0.5) } },
      COLS,
      ROWS,
    );
    const frame = tapeFrame(input({ shape, sep: 1 }));
    const bottom = column(frame, 5);
    expect(bottom[0]).toEqual(STEMS.vocals);
    expect(bottom.filter((c) => c === STEMS.drums)).toHaveLength(0);
  });

  it('passagem: as colunas trocam o ruído pela forma real, espalhadas', () => {
    const half = tapeFrame(input({ resolve: 0.5, sep: 0 }));
    const done = tapeFrame(input({ resolve: 1, sep: 0 }));
    const differs = Array.from({ length: COLS }, (_, c) => c).filter(
      (c) => JSON.stringify(column(half, c)) !== JSON.stringify(column(done, c)),
    );
    expect(differs.length).toBeGreaterThan(0);
    expect(differs.length).toBeLessThan(COLS);
  });

  it('falha: o LED vermelho no ponto em que parou', () => {
    const frame = tapeFrame(input({ sep: 0.5, failed: 99 }));
    expect(column(frame, 9)[0]).toEqual(P.red);
    expect(column(frame, 8)[0]).toBe(P.lit);
  });

  it('cancelada: drena até o começo e se apaga, sem vermelho', () => {
    const draining = tapeFrame(input({ sep: 0.5, cancelled: DRAIN_TICKS / 2 }));
    expect(column(draining, 6)[0]).not.toBe(P.lit);
    const end = tapeFrame(input({ sep: 0.5, cancelled: TAPE_OFF_TICKS }));
    expect(end.every((c) => c[0] === P.off[0] && c[1] === P.off[1])).toBe(true);
    expect(end.some((c) => c === P.red)).toBe(false);
  });
});
