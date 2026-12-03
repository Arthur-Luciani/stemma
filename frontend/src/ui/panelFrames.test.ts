import {
  BLOCK,
  LED_COUNT,
  LED_GRID,
  PANEL_COUNT,
  PANEL_GRID,
  PANEL_LED,
  ledColor,
  signalColor,
  type Rgb,
} from './ledGrid';
import {
  AREA,
  DEFAULT_PALETTE as P,
  FAIL_FINAL,
  FRESH,
  blockOf,
  breakdownFrame,
  crackBlink,
  downloadDefect,
  downloadFrame,
  expandBlocks,
  scatter,
  separatingFrame,
  separationDefect,
  sequencerFrame,
  sequencerPattern,
  shutdownFrame,
  signalFrame,
  textSeed,
  type Frame,
} from './panelFrames';
import { litRanks } from './ledGrid';

const same = (a: Rgb | undefined, b: Rgb | undefined) =>
  !!a && !!b && a.every((v, i) => Math.abs(v - (b[i] ?? 0)) < 0.5);
const isOff = (c: Rgb | undefined) => same(c, P.off);
const row = (frame: Frame, y: number) => frame.slice(y * LED_GRID, (y + 1) * LED_GRID);
/** Uma linha do painel de 48×48. */
const panelRow = (frame: Frame, y: number) => frame.slice(y * PANEL_GRID, (y + 1) * PANEL_GRID);
/** Os LEDs de 48×48 de um bloco (célula de 16×16), em qualquer ordem. */
const ledsOf = (cell: number) =>
  Array.from({ length: PANEL_COUNT }, (_, led) => led).filter((led) => blockOf(led) === cell);

describe('painel de 48×48 (#146)', () => {
  it('a grade é 48×48 e cada célula do desenho de 16×16 ocupa um bloco de 3×3', () => {
    expect(PANEL_GRID).toBe(48);
    expect(PANEL_COUNT).toBe(2304);
    expect(BLOCK).toBe(3);
    expect(AREA).toBe(9);
    expect(ledsOf(0)).toEqual([0, 1, 2, 48, 49, 50, 96, 97, 98]);
    expect(blockOf(PANEL_COUNT - 1)).toBe(LED_COUNT - 1);
  });

  it('expandBlocks leva um quadro de blocos à grade nova, cada célula em 3×3 iguais', () => {
    const blocks: Frame = Array.from({ length: LED_COUNT }, (_, i) => [i, 0, 0] as const);
    const frame = expandBlocks(blocks);
    expect(frame).toHaveLength(PANEL_COUNT);
    for (const cell of [0, 17, 120, 255])
      expect(ledsOf(cell).every((led) => frame[led]?.[0] === cell)).toBe(true);
  });
});

describe('sequenciador da fila', () => {
  it('o padrão sai do id da sessão: mesma música, mesmo padrão; outra, outro', () => {
    const a = sequencerPattern(textSeed('sessao-a'));
    expect(sequencerPattern(textSeed('sessao-a'))).toEqual(a);
    expect(sequencerPattern(textSeed('sessao-b'))).not.toEqual(a);
  });

  it('a coluna do passo varre (~200 ms por passo)', () => {
    const pattern = sequencerPattern(1);
    const at = (tick: number) => sequencerFrame({ pattern, tick, next: false, palette: P });
    // tique 0 e 1 são o passo 0; o tique 2 já é o passo 1.
    expect(isOff(at(0)[LED_GRID * 7])).toBe(false);
    expect(at(0)[LED_GRID * 7 + 1]).toEqual(at(1)[LED_GRID * 7 + 1]);
    expect(at(2)[LED_GRID * 7 + 1]).not.toEqual(at(0)[LED_GRID * 7 + 1]);
  });

  it('o baixo só entra quando é a próxima (o padrão cresce)', () => {
    const pattern = sequencerPattern(1);
    const lit = (next: boolean) =>
      sequencerFrame({ pattern, tick: 0, next, still: true, palette: P }).filter((c) => !isOff(c))
        .length;
    expect(lit(true)).toBeGreaterThan(lit(false));
  });

  it('na grade nova, o desenho de hoje em blocos de 3×3', () => {
    const pattern = sequencerPattern(1);
    const blocks = sequencerFrame({ pattern, tick: 5, next: true, palette: P });
    const frame = expandBlocks(blocks);
    expect(frame).toHaveLength(PANEL_COUNT);
    expect(ledsOf(7 * LED_GRID + 3).every((led) => frame[led] === blocks[7 * LED_GRID + 3])).toBe(
      true,
    );
  });

  it('"reduzir movimento": o padrão parado, sem a coluna do passo', () => {
    const pattern = sequencerPattern(1);
    const a = sequencerFrame({ pattern, tick: 0, next: true, still: true, palette: P });
    const b = sequencerFrame({ pattern, tick: 37, next: true, still: true, palette: P });
    expect(b).toEqual(a);
  });
});

describe('baixando', () => {
  it('conectando: só a linha de baixo acende', () => {
    const frame = downloadFrame({ moment: 'connecting', rows: 0, tick: 3, palette: P });
    expect(frame.slice(0, LED_COUNT - LED_GRID).every(isOff)).toBe(true);
    expect(row(frame, 15).some((c) => !isOff(c))).toBe(true);
  });

  it('chegando: as linhas de baixo para cima com o sinal; o resto apagado', () => {
    const frame = downloadFrame({ moment: 'arriving', rows: 4, tick: 0, still: true, palette: P });
    expect(row(frame, 11).every(isOff)).toBe(true);
    expect(same(frame[13 * LED_GRID], signalColor(13 * LED_GRID))).toBe(true);
    // A linha de cima das que chegaram brilha.
    expect(same(frame[12 * LED_GRID], signalColor(12 * LED_GRID))).toBe(false);
  });

  it('procurando a capa: o painel cheio do sinal (parado com "reduzir movimento")', () => {
    const frame = downloadFrame({ moment: 'cover', rows: 0, tick: 0, still: true, palette: P });
    expect(frame).toEqual(signalFrame());
  });
});

describe('separando', () => {
  const pixels = new Uint8Array(PANEL_COUNT * 3).fill(180);
  const ranks = litRanks(9, PANEL_COUNT);
  const colored = ledColor(180, 180, 180, PANEL_LED);
  const litLeds = (lit: number) =>
    separatingFrame({ pixels, ranks, lit, amp: 0, glow: false, palette: P }).flatMap((c, i) =>
      same(c, colored) ? [i] : [],
    );

  it('o quadro é de 48×48 em toda etapa', () => {
    for (const lit of [0, 1, 700, PANEL_COUNT])
      expect(separatingFrame({ pixels, ranks, lit, amp: 0.5, palette: P })).toHaveLength(
        PANEL_COUNT,
      );
    expect(separatingFrame({ pixels: null, ranks, lit: 0, amp: 0, palette: P })).toHaveLength(
      PANEL_COUNT,
    );
  });

  it('os recém-acesos brilham mais com mais energia', () => {
    const fresh = ranks.indexOf(999);
    const calm = separatingFrame({ pixels, ranks, lit: 1000, amp: 0, palette: P })[fresh];
    const loud = separatingFrame({ pixels, ranks, lit: 1000, amp: 1, palette: P })[fresh];
    expect((loud?.[0] ?? 0) + (loud?.[2] ?? 0)).toBeGreaterThan(
      (calm?.[0] ?? 0) + (calm?.[2] ?? 0),
    );
  });

  it('o brilho dos recém-acesos escala com a grade (14 LEDs de 16×16 = 126 de 48×48)', () => {
    expect(FRESH).toBe(14 * AREA);
    const lit = 1000;
    const glowing = separatingFrame({ pixels, ranks, lit, amp: 1, palette: P }).filter(
      (c) => !same(c, colored) && !same(c, [196, 196, 196]),
    );
    // O mais antigo da janela (idade = FRESH) já assentou.
    expect(glowing).toHaveLength(FRESH - 1);
  });

  it('sem brilho com "reduzir movimento"', () => {
    const a = separatingFrame({ pixels, ranks, lit: 100, amp: 0, glow: false, palette: P });
    const b = separatingFrame({ pixels, ranks, lit: 100, amp: 1, glow: false, palette: P });
    expect(b).toEqual(a);
  });

  it('acende ponto a ponto, na proporção, e a ordem é estável (quem acendeu continua aceso)', () => {
    const a = litLeds(500);
    const b = litLeds(900);
    expect(a).toHaveLength(500);
    expect(b).toHaveLength(900);
    expect(a.every((led) => b.includes(led))).toBe(true);
    expect(litLeds(500)).toEqual(a);
    // Espalhado, não em varredura: os 500 primeiros cobrem o painel todo.
    expect(new Set(a.map((led) => Math.floor(led / PANEL_GRID) % 8)).size).toBe(8);
  });

  it('sem a capa, o sinal faz o papel do cinza, em blocos de 3×3', () => {
    const frame = separatingFrame({ pixels: null, ranks, lit: 0, amp: 0, palette: P });
    for (const cell of [0, 100, 255])
      expect(new Set(ledsOf(cell).map((led) => JSON.stringify(frame[led]))).size).toBe(1);
    expect(same(frame[0], signalColor(0))).toBe(true);
  });
});

describe('passagens sem corte seco', () => {
  const from = expandBlocks(signalFrame());
  const to: Frame = Array.from({ length: PANEL_COUNT }, () => [200, 40, 40] as const);
  const flash = 22 * AREA;
  const changed = (frame: Frame) => frame.filter((c, i) => !same(c, from[i])).length;

  it('no começo é o quadro de antes; no fim, o novo; no meio, LED a LED', () => {
    expect(scatter({ from, to, t: 0, flash, amount: 0.45, palette: P })).toEqual(from);
    expect(scatter({ from, to, t: 1, flash, amount: 0.45, palette: P })).toEqual(to);
    const half = scatter({ from, to, t: 0.5, flash, amount: 0.45, palette: P });
    expect(half).toHaveLength(PANEL_COUNT);
    expect(changed(half)).toBe(PANEL_COUNT / 2);
  });

  it('o LED recém-trocado brilha um instante', () => {
    const order = litRanks(77, PANEL_COUNT);
    const half = scatter({ from, to, t: 0.5, order, flash, amount: 0.45, palette: P });
    const newest = order.indexOf(PANEL_COUNT / 2 - 1);
    expect(same(half[newest], to[newest])).toBe(false);
  });
});

describe('falha e cancelada', () => {
  const base = expandBlocks(signalFrame());

  it('o defeito é o bloco do último LED aceso (separação) ou um da linha de cima (download)', () => {
    const ranks = litRanks(3, PANEL_COUNT);
    expect(separationDefect(ranks, 400)).toBe(blockOf(ranks.indexOf(399)));
    expect(separationDefect(ranks, 0)).toBe(120);
    expect(Math.floor(downloadDefect(6) / LED_GRID)).toBe(10);
  });

  it('assentada: o defeito é um bloco 3×3 preso em vermelho, no lugar dele, e a rachadura corre', () => {
    const frame = breakdownFrame({ base, defect: 120, f: FAIL_FINAL, palette: P });
    expect(frame).toHaveLength(PANEL_COUNT);
    const red = frame.flatMap((c, i) => (c === P.red ? [i] : []));
    expect(red).toEqual(ledsOf(120));
    expect(red).toHaveLength(AREA);
    // A rachadura é de blocos inteiros: os mortos vêm de 9 em 9.
    const dead = frame.filter((c) => c === P.dead).length;
    expect(dead).toBeGreaterThan(5 * AREA);
    expect(dead % AREA).toBe(0);
    expect(crackBlink(FAIL_FINAL)).toBe(false);
    expect(crackBlink(30)).toBe(true);
  });

  it('o defeito de um bloco qualquer fica no bloco dele (separação e download)', () => {
    const ranks = litRanks(3, PANEL_COUNT);
    for (const defect of [separationDefect(ranks, 400), downloadDefect(6)]) {
      const frame = breakdownFrame({ base, defect, f: FAIL_FINAL, palette: P });
      expect(frame.flatMap((c, i) => (c === P.red ? [i] : []))).toEqual(ledsOf(defect));
    }
  });

  it('o defeito pisca antes de assentar, também em bloco', () => {
    const frame = breakdownFrame({ base, defect: 120, f: 1, palette: P });
    const changed = frame.flatMap((c, i) => (c === base[i] ? [] : [i]));
    expect(changed).toEqual(ledsOf(120));
  });

  it('cancelada: desliga de cima para baixo, por linha de bloco, e não tem vermelho', () => {
    const half = shutdownFrame({ base, pixels: null, f: 4, palette: P });
    expect(panelRow(half, 0).every(isOff)).toBe(true);
    expect(panelRow(half, 20).every(isOff)).toBe(true);
    expect(panelRow(half, PANEL_GRID - 1)).toEqual(panelRow(base, PANEL_GRID - 1));
    const end = shutdownFrame({ base, pixels: null, f: 9, palette: P });
    expect(end.every(isOff)).toBe(true);
    expect(end.some((c) => same(c, P.red))).toBe(false);
  });

  it('cancelada: o fantasma da capa vem dos 2304 LEDs', () => {
    const pixels = new Uint8Array(PANEL_COUNT * 3).fill(200);
    const end = shutdownFrame({ base, pixels, f: 9, palette: P });
    expect(end).toHaveLength(PANEL_COUNT);
    expect(end.every((c) => !isOff(c))).toBe(true);
  });
});
