import { STEMS } from '../audio/stems';
import {
  BRIGHTNESS_MS,
  LED_PAD,
  cellColor,
  ledHeight,
  ledLayout,
  ledRect,
  levelHeight,
  litColumns,
  normalizeGains,
  parseColor,
  readPalette,
  sameGains,
  sameLit,
  stemShade,
  stepGains,
  stepLit,
  waveColumns,
  windowPeaks,
  type LedPalette,
  type StemPeaksMap,
  type WaveCell,
} from './waveGrid';

const PALETTE: LedPalette = {
  back: [13, 12, 10],
  off: [34, 32, 27],
  lit: [236, 226, 204],
  white: [255, 250, 238],
  stems: {
    vocals: [108, 184, 240],
    drums: [224, 122, 79],
    bass: [63, 184, 150],
    other: [201, 139, 208],
  },
};

const flat = (value: number, length = 8) => Array.from({ length }, () => value);
const heights = (columns: WaveCell[][]) => columns.map((c) => c.filter((k) => k !== null).length);
const count = (column: WaveCell[], kind: WaveCell) => column.filter((k) => k === kind).length;
/** Os LEDs acesos (de baixo para cima) como texto: `vocals,vocals,drums`. */
const stack = (column: WaveCell[]) => column.filter((k) => k !== null).join(',');

describe('tamanho', () => {
  it('cabem colunas e linhas de LED quadrado com 1 px de vão e margem de 4 px', () => {
    // 6 de LED + 1 de vão = 7 por coluna; (100 − 8 + 1) / 7 = 13
    const layout = ledLayout(100, 60, { cell: 6 });
    expect(layout.cols).toBe(13);
    expect(layout.rows).toBe(Math.floor((60 - 2 * LED_PAD + 1) / 7));
  });

  it('com linhas fixas, a altura é a do painel e a grade começa na margem', () => {
    const height = ledHeight(8, 6);
    expect(height).toBe(8 * 7 - 1 + 2 * LED_PAD);
    const layout = ledLayout(100, height, { cell: 6, rows: 8 });
    expect(layout.rows).toBe(8);
    expect(layout.y0).toBe(LED_PAD);
  });

  it('centraliza a grade na sobra da largura', () => {
    const layout = ledLayout(100, 60, { cell: 6 });
    const used = layout.cols * 7 - 1;
    expect(layout.x0).toBe(Math.round((100 - used) / 2));
  });

  it('tamanho zero não tem colunas nem quebra', () => {
    expect(ledLayout(0, 0, { cell: 6 })).toMatchObject({ cols: 0, rows: 0 });
    expect(waveColumns({ mode: 'stack' }, 0, 8)).toEqual([]);
  });

  it('em px de dispositivo, o vão continua inteiro e de pelo menos 1 px', () => {
    const layout = ledLayout(100, 60, { cell: 6 });
    for (const dpr of [1, 1.5, 2, 2.625, 3]) {
      const a = ledRect(layout, 0, 0, dpr);
      const b = ledRect(layout, 1, 0, dpr);
      expect(Number.isInteger(a.x) && Number.isInteger(a.size)).toBe(true);
      expect(b.x - (a.x + a.size)).toBeGreaterThanOrEqual(1);
      expect(a.size).toBeGreaterThan(0);
    }
    expect(ledRect(layout, 2, 3, 1)).toMatchObject({ size: 6 });
  });
});

describe('grade em px de dispositivo (DPR fracionário)', () => {
  it('nenhum LED passa do canvas e o vão nunca some, em qualquer DPR e largura', () => {
    for (const dpr of [0.75, 1, 1.25, 1.5, 2, 2.25, 2.5, 2.625, 3]) {
      for (const width of [100, 322, 360, 390, 1200]) {
        const height = ledHeight(8, 6);
        const layout = ledLayout(width, height, { cell: 6, rows: 8 });
        const canvasW = Math.max(1, Math.round(width * dpr));
        const canvasH = Math.max(1, Math.round(height * dpr));
        for (let col = 0; col < layout.cols; col++) {
          const rect = ledRect(layout, col, 0, dpr);
          expect(rect.x + rect.size, `${String(dpr)}x ${String(width)}`).toBeLessThanOrEqual(
            canvasW,
          );
          expect(rect.x).toBeGreaterThanOrEqual(0);
          if (col > 0) {
            const before = ledRect(layout, col - 1, 0, dpr);
            expect(rect.x - (before.x + before.size)).toBeGreaterThanOrEqual(1);
          }
        }
        for (let row = 0; row < layout.rows; row++) {
          const rect = ledRect(layout, 0, row, dpr);
          expect(rect.y + rect.size, `${String(dpr)}x linha ${String(row)}`).toBeLessThanOrEqual(
            canvasH,
          );
          if (row > 0) {
            const above = ledRect(layout, 0, row - 1, dpr);
            expect(rect.y - (above.y + above.size)).toBeGreaterThanOrEqual(1);
          }
        }
      }
    }
  });

  it('o LED é quadrado', () => {
    const layout = ledLayout(360, 60, { cell: 6 });
    for (const dpr of [1, 1.5, 2.625]) {
      const rect = ledRect(layout, 3, 2, dpr);
      expect(rect.size).toBeGreaterThan(0);
    }
  });
});

describe('alturas', () => {
  it('a altura é a energia em LEDs, com pelo menos 1 acima do mínimo e 0 abaixo', () => {
    expect(levelHeight(1, 8)).toBe(8);
    expect(levelHeight(0.5, 8)).toBe(4);
    expect(levelHeight(0.1, 8)).toBe(1);
    expect(levelHeight(0.02, 8)).toBe(0);
    expect(levelHeight(0, 8)).toBe(0);
  });

  it('valores fora da faixa ou inválidos não passam das linhas', () => {
    expect(levelHeight(3, 8)).toBe(8);
    expect(levelHeight(-1, 8)).toBe(0);
    expect(levelHeight(Number.NaN, 8)).toBe(0);
    expect(levelHeight(1, 0)).toBe(0);
  });

  it('a altura da coluna escala com as linhas', () => {
    const peaks = { vocals: flat(0.5), drums: flat(0.5) };
    const few = heights(waveColumns({ mode: 'stack', peaks }, 4, 4));
    const many = heights(waveColumns({ mode: 'stack', peaks }, 4, 12));
    expect(few).toEqual([4, 4, 4, 4]);
    expect(many).toEqual([12, 12, 12, 12]);
  });

  it('a mistura é normalizada pelo ponto mais forte: o refrão enche e o verso é proporcional', () => {
    const peaks = { vocals: [0.2, 0.4], drums: [0.2, 0.4] };
    expect(heights(waveColumns({ mode: 'stack', peaks }, 2, 10))).toEqual([5, 10]);
  });

  it('a energia dos peaks de origem dá a altura quando existe', () => {
    const peaks = { vocals: [1, 1] };
    const energy = [0.25, 1];
    expect(heights(waveColumns({ mode: 'stack', peaks, energy }, 2, 8))).toEqual([2, 8]);
  });

  it('reamostra os peaks para as colunas pelo máximo de cada trecho', () => {
    const peaks = { vocals: [0, 1, 0, 0] };
    expect(heights(waveColumns({ mode: 'stack', peaks }, 2, 4))).toEqual([4, 0]);
  });
});

describe('pilha', () => {
  it('empilha de baixo para cima: voz, bateria, baixo e outros', () => {
    const peaks = { vocals: [1], drums: [1], bass: [1], other: [1] };
    const [column] = waveColumns({ mode: 'stack', peaks }, 1, 8);
    expect(stack(column ?? [])).toBe('vocals,vocals,drums,drums,bass,bass,other,other');
  });

  it('cada stem ocupa a sua proporção da coluna', () => {
    const peaks = { vocals: [0.75], drums: [0.25] };
    const [column] = waveColumns({ mode: 'stack', peaks }, 1, 8);
    expect(count(column ?? [], 'vocals')).toBe(6);
    expect(count(column ?? [], 'drums')).toBe(2);
  });

  it('a soma das partes é sempre a altura da coluna, sem sobra nem buraco', () => {
    const peaks = {
      vocals: [0.37, 0.9],
      drums: [0.21, 0.5],
      bass: [0.44, 0.1],
      other: [0.05, 0.3],
    };
    for (const rows of [4, 6, 8, 10, 14]) {
      const columns = waveColumns({ mode: 'stack', peaks }, 2, rows);
      for (const column of columns) {
        const lit = column.filter((k) => k !== null).length;
        const holes = column.slice(0, lit).some((k) => k === null);
        expect(holes).toBe(false);
        expect(lit).toBeGreaterThan(0);
      }
    }
  });

  it('um stem sem som naquele ponto não ocupa LED', () => {
    const peaks = { vocals: [0], drums: [1], bass: [0], other: [0] };
    const [column] = waveColumns({ mode: 'stack', peaks }, 1, 8);
    expect(stack(column ?? [])).toBe(Array(8).fill('drums').join(','));
  });

  it('sem peaks (fita sem forma), nenhum LED aceso', () => {
    for (const peaks of [undefined, null, {}, { vocals: [] }] as (
      StemPeaksMap | null | undefined
    )[]) {
      const columns = waveColumns({ mode: 'stack', peaks }, 5, 6);
      expect(columns).toHaveLength(5);
      expect(heights(columns)).toEqual([0, 0, 0, 0, 0]);
    }
  });

  it('só com a energia da origem, a coluna é toda neutra', () => {
    const [column] = waveColumns({ mode: 'stack', energy: [1] }, 1, 6);
    expect(stack(column ?? [])).toBe(Array(6).fill('lit').join(','));
  });

  it('stems parciais (últimos ~8%): os gravados pintam a parte deles e a forma não muda', () => {
    const all = { vocals: [1, 1], drums: [1, 1], bass: [1, 1], other: [1, 1] };
    const energy = [0.5, 1];
    const full = waveColumns({ mode: 'stack', peaks: all, energy }, 2, 8);
    const partial = waveColumns(
      { mode: 'stack', peaks: { vocals: all.vocals, drums: all.drums }, energy },
      2,
      8,
    );
    // Duas de quatro gravadas: metade da coluna colorida, o resto neutro.
    expect(stack(partial[1] ?? [])).toBe('vocals,vocals,drums,drums,lit,lit,lit,lit');
    expect(heights(partial)).toEqual(heights(full));
    expect(partial.map((c) => c.map((k) => k !== null))).toEqual(
      full.map((c) => c.map((k) => k !== null)),
    );
  });

  it('só uma camada (passagem do PC): o stem no mesmo lugar da pilha, o resto vazio', () => {
    const peaks = { vocals: [1], drums: [1], bass: [1], other: [1] };
    const [column] = waveColumns({ mode: 'stack', peaks, only: 'bass' }, 1, 8);
    expect(column).toEqual([null, null, null, null, 'bass', 'bass', null, null]);
    // As 4 camadas juntas refazem a pilha inteira.
    const [whole] = waveColumns({ mode: 'stack', peaks }, 1, 8);
    const layers = (['vocals', 'drums', 'bass', 'other'] as const).map(
      (only) => waveColumns({ mode: 'stack', peaks, only }, 1, 8)[0] ?? [],
    );
    const merged = (whole ?? []).map((_, k) => layers.find((l) => l[k] !== null)?.[k] ?? null);
    expect(merged).toEqual(whole);
  });
});

describe('faixa', () => {
  it('um stem só, com a altura do peak dele e a cor dele', () => {
    const peaks = { drums: [0.5, 1, 0], vocals: [1, 1, 1] };
    const columns = waveColumns({ mode: 'lane', stem: 'drums', peaks }, 3, 8);
    expect(heights(columns)).toEqual([4, 8, 0]);
    expect(new Set(columns.flat().filter((k) => k !== null))).toEqual(new Set(['drums']));
  });

  it('sem o stem ou sem peaks, nenhum LED', () => {
    expect(
      heights(waveColumns({ mode: 'lane', stem: 'bass', peaks: { vocals: [1] } }, 3, 8)),
    ).toEqual([0, 0, 0]);
    expect(heights(waveColumns({ mode: 'lane', peaks: { vocals: [1] } }, 3, 8))).toEqual([0, 0, 0]);
    expect(heights(waveColumns({ mode: 'lane', stem: 'bass' }, 3, 8))).toEqual([0, 0, 0]);
  });
});

describe('brilho', () => {
  const color = (gain: number) => stemShade('vocals', gain, PALETTE);
  const sum = (c: readonly number[]) => c.reduce((total, v) => total + v, 0);

  it('0 é o fantasma: quase o LED apagado, com um resto da cor', () => {
    const ghost = color(0);
    expect(ghost).not.toEqual(PALETTE.off);
    expect(sum(ghost)).toBeLessThan(sum(color(0.3)));
    // Mais perto do apagado do que da cor.
    expect(Math.abs(ghost[2] - PALETTE.off[2])).toBeLessThan(
      Math.abs(ghost[2] - PALETTE.stems.vocals[2]),
    );
  });

  it('1 é a cor do stem, sem tirar nem pôr', () => {
    expect(color(1)).toEqual(PALETTE.stems.vocals);
  });

  it('entre 0 e 1 sobe da sombra até a cor, sem passar dela', () => {
    const levels = [0.1, 0.25, 0.5, 0.75, 1].map((g) => sum(color(g)));
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
    expect(Math.max(...levels)).toBe(sum(PALETTE.stems.vocals));
  });

  it('acima de 1 clareia em direção ao branco, até a metade do caminho', () => {
    expect(sum(color(1.2))).toBeGreaterThan(sum(color(1)));
    expect(sum(color(1.5))).toBeGreaterThan(sum(color(1.2)));
    const max = color(10);
    const half = PALETTE.stems.vocals.map((v, i) => v + ((PALETTE.white[i] ?? 0) - v) * 0.5);
    expect(max.map(Math.round)).toEqual(half.map(Math.round));
    expect(color(100)).toEqual(max);
  });

  it('brilho de LED apagado não existe: apagado é sempre o apagado, e o neutro ignora o brilho', () => {
    const gains = normalizeGains({ vocals: 0, drums: 3 });
    expect(cellColor(null, 1, gains, PALETTE)).toEqual(PALETTE.off);
    expect(cellColor('lit', 1, gains, PALETTE)).toEqual(PALETTE.lit);
  });

  it('a forma nunca muda com o brilho: os mesmos LEDs acesos com qualquer mixagem', () => {
    const peaks = { vocals: [0.4, 0.9], drums: [0.7, 0.2], bass: [0.3, 0.6], other: [0.5, 0.5] };
    const shape = waveColumns({ mode: 'stack', peaks }, 2, 8);
    // `waveColumns` nem recebe o brilho: o brilho só troca a cor de cada LED aceso, e um LED
    // aceso (mesmo fantasma) nunca tem a cor do LED apagado.
    const painted = (gains: Partial<Record<(typeof STEMS)[number], number>>) =>
      shape.map((column) =>
        column.map(
          (kind) =>
            cellColor(kind, 1, normalizeGains(gains), PALETTE).join() !== PALETTE.off.join(),
        ),
      );
    const normal = painted({});
    expect(normal.flat().some(Boolean)).toBe(true);
    for (const gains of [
      { vocals: 0 },
      { drums: 0, bass: 0, other: 0 },
      { vocals: 2 },
      { other: 0.5 },
    ]) {
      expect(painted(gains)).toEqual(normal);
    }
  });

  it('sem brilho informado, tudo em 1; inválido volta ao normal e negativo vira 0', () => {
    expect(normalizeGains()).toEqual({ vocals: 1, drums: 1, bass: 1, other: 1 });
    expect(normalizeGains({ vocals: Number.NaN, drums: -2, bass: 1.5 })).toEqual({
      vocals: 1,
      drums: 0,
      bass: 1.5,
      other: 1,
    });
  });
});

describe('transição de brilho', () => {
  const from = normalizeGains({ vocals: 0 });
  const to = normalizeGains({ vocals: 1 });

  it('dura ~150 ms', () => {
    expect(BRIGHTNESS_MS).toBe(150);
  });

  it('vai do brilho de partida ao de chegada, passando pelo meio', () => {
    expect(stepGains(from, to, 0)).toEqual(from);
    expect(stepGains(from, to, 1)).toEqual(to);
    expect(stepGains(from, to, 0.5).vocals).toBeCloseTo(0.5);
    expect(stepGains(from, to, 0.5).drums).toBe(1);
  });

  it('o passo fica entre os extremos mesmo com t fora de 0–1', () => {
    expect(stepGains(from, to, -1)).toEqual(from);
    expect(stepGains(from, to, 4)).toEqual(to);
  });

  it('compara dois brilhos por valor', () => {
    expect(sameGains(normalizeGains({ vocals: 1 }), normalizeGains())).toBe(true);
    expect(sameGains(from, to)).toBe(false);
  });
});

describe('loop', () => {
  it('acende só as colunas dentro do trecho (pelo centro de cada uma)', () => {
    // 10 colunas em 100 s; trecho de 20 s a 50 s: centros em 25, 35, 45
    expect(litColumns({ a: 20, b: 50 }, 100, 10)).toEqual([0, 0, 1, 1, 1, 0, 0, 0, 0, 0]);
  });

  it('sem loop, sem duração ou trecho inválido, tudo aceso', () => {
    expect(litColumns(null, 100, 4)).toEqual([1, 1, 1, 1]);
    expect(litColumns({ a: 0, b: 50 }, 0, 4)).toEqual([1, 1, 1, 1]);
    expect(litColumns({ a: 50, b: 20 }, 100, 4)).toEqual([1, 1, 1, 1]);
  });

  it('fora do loop, o LED aceso vira o fantasma (como um stem mudo); o apagado não muda', () => {
    const gains = normalizeGains({ drums: 1.4 });
    expect(cellColor('drums', 0, gains, PALETTE)).toEqual(stemShade('drums', 0, PALETTE));
    expect(cellColor('drums', 1, gains, PALETTE)).toEqual(stemShade('drums', 1.4, PALETTE));
    expect(cellColor(null, 0, gains, PALETTE)).toEqual(PALETTE.off);
    expect(cellColor('lit', 0, gains, PALETTE)).not.toEqual(PALETTE.lit);
    expect(cellColor('lit', 0, gains, PALETTE)).not.toEqual(PALETTE.off);
  });

  it('a transição apaga e acende aos poucos', () => {
    expect(stepLit([1, 1], [0, 1], 0.5)).toEqual([0.5, 1]);
    expect(stepLit([1], [0, 1], 0.5)).toEqual([0, 1]);
    expect(sameLit([1, 0], [1, 0])).toBe(true);
  });

  it('janela: só o pedaço da música, em cada stem', () => {
    const peaks = { vocals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], drums: [] };
    expect(windowPeaks(peaks, { a: 20, b: 50 }, 100)).toEqual({ vocals: [2, 3, 4] });
    expect(windowPeaks(peaks, null, 100)).toBe(peaks);
    expect(windowPeaks(null, { a: 0, b: 1 }, 100)).toBeNull();
  });
});

describe('cores dos tokens', () => {
  it('lê #rgb, #rrggbb e rgb()', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor(' #0d0c0a ')).toEqual([13, 12, 10]);
    expect(parseColor('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(parseColor('')).toBeNull();
    expect(parseColor('azul')).toBeNull();
  });

  it('monta a paleta com os tokens --led-*; o que falta vira cinza visível', () => {
    const values: Record<string, string> = {
      '--led-back': '#0d0c0a',
      '--led-vocals': '#6cb8f0',
    };
    const palette = readPalette({ getPropertyValue: (name) => values[name] ?? '' });
    expect(palette.back).toEqual([13, 12, 10]);
    expect(palette.stems.vocals).toEqual([108, 184, 240]);
    expect(palette.off).toEqual([128, 128, 128]);
  });
});
