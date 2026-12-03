import { LED_COUNT, LED_GRID, signalColor, type Rgb } from './ledGrid';
import {
  DEFAULT_PALETTE as P,
  FAIL_FINAL,
  breakdownFrame,
  crackBlink,
  downloadDefect,
  downloadFrame,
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
  const pixels = new Uint8Array(LED_COUNT * 3).fill(180);
  const ranks = litRanks(9);

  it('os recém-acesos brilham mais com mais energia', () => {
    const fresh = ranks.indexOf(99);
    const calm = separatingFrame({ pixels, ranks, lit: 100, amp: 0, palette: P })[fresh];
    const loud = separatingFrame({ pixels, ranks, lit: 100, amp: 1, palette: P })[fresh];
    expect((loud?.[0] ?? 0) + (loud?.[2] ?? 0)).toBeGreaterThan(
      (calm?.[0] ?? 0) + (calm?.[2] ?? 0),
    );
  });

  it('sem brilho com "reduzir movimento"', () => {
    const a = separatingFrame({ pixels, ranks, lit: 100, amp: 0, glow: false, palette: P });
    const b = separatingFrame({ pixels, ranks, lit: 100, amp: 1, glow: false, palette: P });
    expect(b).toEqual(a);
  });
});

describe('passagens sem corte seco', () => {
  const from = signalFrame();
  const to: Frame = Array.from({ length: LED_COUNT }, () => [200, 40, 40] as const);
  const changed = (frame: Frame) => frame.filter((c, i) => !same(c, from[i])).length;

  it('no começo é o quadro de antes; no fim, o novo; no meio, LED a LED', () => {
    expect(scatter({ from, to, t: 0, flash: 22, amount: 0.45, palette: P })).toEqual(from);
    expect(scatter({ from, to, t: 1, flash: 22, amount: 0.45, palette: P })).toEqual(to);
    const half = scatter({ from, to, t: 0.5, flash: 22, amount: 0.45, palette: P });
    expect(changed(half)).toBe(LED_COUNT / 2);
  });

  it('o LED recém-trocado brilha um instante', () => {
    const order = litRanks(77);
    const half = scatter({ from, to, t: 0.5, order, flash: 22, amount: 0.45, palette: P });
    const newest = order.indexOf(127);
    expect(same(half[newest], to[newest])).toBe(false);
  });
});

describe('falha e cancelada', () => {
  const base = signalFrame();

  it('o defeito é o último LED aceso (separação) ou um da linha de cima (download)', () => {
    const ranks = litRanks(3);
    expect(ranks[separationDefect(ranks, 40)]).toBe(39);
    expect(Math.floor(downloadDefect(6) / LED_GRID)).toBe(10);
  });

  it('assentada: o defeito preso em vermelho e a rachadura de LEDs mortos', () => {
    const frame = breakdownFrame({ base, defect: 120, f: FAIL_FINAL, palette: P });
    expect(frame[120]).toEqual(P.red);
    expect(frame.filter((c) => c === P.dead).length).toBeGreaterThan(5);
    expect(crackBlink(FAIL_FINAL)).toBe(false);
    expect(crackBlink(30)).toBe(true);
  });

  it('cancelada: desliga de cima para baixo e não tem vermelho', () => {
    const half = shutdownFrame({ base, pixels: null, f: 4, palette: P });
    expect(row(half, 0).every(isOff)).toBe(true);
    expect(row(half, 15)).toEqual(row(base, 15));
    const end = shutdownFrame({ base, pixels: null, f: 9, palette: P });
    expect(end.every(isOff)).toBe(true);
    expect(end.some((c) => same(c, P.red))).toBe(false);
  });
});
