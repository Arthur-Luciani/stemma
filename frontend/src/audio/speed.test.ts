import {
  bpmBounds,
  bpmToPct,
  clampPct,
  isFast,
  isOriginal,
  onSpeedKey,
  pctToBpm,
  pctToRate,
  referenceBpm,
  roundPct,
  SPEED_KEYS,
  speedKeyActive,
  speedSide,
  stepSpeed,
  stepSpeedHeld,
} from './speed';

describe('% ↔ BPM (#212)', () => {
  it('100% é o BPM original; 110% de 120 é 132', () => {
    expect(pctToBpm(100, 120)).toBe(120);
    expect(pctToBpm(110, 120)).toBe(132);
    expect(pctToBpm(50, 120)).toBe(60);
    expect(pctToBpm(150, 120)).toBe(180);
  });

  it('o caminho de volta fecha: BPM → % → BPM', () => {
    for (const bpm of [60, 82, 95, 120, 133, 174]) {
      for (let target = Math.round(bpm / 2); target <= Math.round(bpm * 1.5); target += 1) {
        expect(pctToBpm(bpmToPct(target, bpm), bpm)).toBe(target);
      }
    }
  });

  it('o BPM de referência é o medido, arredondado (original 120 para 120,4)', () => {
    expect(referenceBpm(120.4)).toBe(120);
    expect(referenceBpm(87.5)).toBe(88);
    expect(pctToBpm(100, 120.4)).toBe(120);
    expect(bpmToPct(132, 120.4)).toBeCloseTo(110);
  });

  it('a faixa vai de 50% a 150%, também em BPM', () => {
    expect(clampPct(10)).toBe(50);
    expect(clampPct(300)).toBe(150);
    expect(bpmToPct(10, 120)).toBe(50);
    expect(bpmToPct(500, 120)).toBe(150);
    expect(bpmBounds(120)).toEqual({ min: 60, original: 120, max: 180 });
    expect(bpmBounds(87.5)).toEqual({ min: 44, original: 88, max: 132 });
  });

  it('a taxa do áudio é a % / 100', () => {
    expect(pctToRate(100)).toBe(1);
    expect(pctToRate(75)).toBe(0.75);
    expect(pctToRate(999)).toBe(1.5);
  });

  it('original e aviso de qualidade (acima de 130%)', () => {
    expect(isOriginal(100)).toBe(true);
    expect(isOriginal(100.4)).toBe(true);
    expect(isOriginal(101)).toBe(false);
    expect(isFast(130)).toBe(false);
    expect(isFast(130.4)).toBe(false);
    expect(isFast(131)).toBe(true);
    expect(roundPct(99.6)).toBe(100);
  });
});

describe('passo do − e do +', () => {
  it('com BPM, anda 1 BPM por vez', () => {
    expect(pctToBpm(stepSpeed(100, 1, 120), 120)).toBe(121);
    expect(pctToBpm(stepSpeed(100, -1, 120), 120)).toBe(119);
    expect(pctToBpm(stepSpeed(bpmToPct(132, 120), 1, 120), 120)).toBe(133);
  });

  it('com BPM alto, cada clique muda o slider (nunca empaca)', () => {
    // 1 BPM de 300 é 0,33%: dois BPM caem no mesmo % inteiro.
    let pct = 100;
    for (let i = 0; i < 6; i += 1) {
      const next = stepSpeed(pct, 1, 300);
      expect(roundPct(next)).toBeGreaterThan(roundPct(pct));
      pct = next;
    }
  });

  it('sem BPM, anda de 5 em 5%', () => {
    expect(stepSpeed(100, 1, null)).toBe(105);
    expect(stepSpeed(100, -1, null)).toBe(95);
    expect(stepSpeed(97, 1, null)).toBe(100);
    expect(stepSpeed(97, -1, null)).toBe(95);
  });

  it('para nos limites', () => {
    expect(stepSpeed(150, 1, null)).toBe(150);
    expect(stepSpeed(50, -1, null)).toBe(50);
    expect(stepSpeed(150, 1, 120)).toBe(150);
    expect(stepSpeed(50, -1, 120)).toBe(50);
  });
});

describe('segurar o − e o + (#249)', () => {
  it('rápido: 5 BPM por vez, caindo nos múltiplos de 5', () => {
    expect(pctToBpm(stepSpeed(bpmToPct(96, 120), 1, 120, true), 120)).toBe(100);
    expect(pctToBpm(stepSpeed(bpmToPct(100, 120), 1, 120, true), 120)).toBe(105);
    expect(pctToBpm(stepSpeed(bpmToPct(100, 120), -1, 120, true), 120)).toBe(95);
  });

  it('rápido sem BPM: 10% por vez', () => {
    expect(stepSpeed(100, 1, null, true)).toBe(110);
    expect(stepSpeed(100, -1, null, true)).toBe(90);
  });

  it('vindo de baixo, a repetição para no original', () => {
    const below = bpmToPct(118, 120);
    const first = stepSpeedHeld(below, 1, 120, speedSide(below));
    expect(first.done).toBe(false);
    const second = stepSpeedHeld(first.pct, 1, 120, -1);
    expect(pctToBpm(second.pct, 120)).toBe(120);
    expect(second.done).toBe(true);
    // Continuar segurando não passa dele.
    expect(stepSpeedHeld(second.pct, 1, 120, -1)).toEqual({ pct: 100, done: true });
  });

  it('o passo rápido que atravessaria o original cai nele', () => {
    const next = stepSpeedHeld(bpmToPct(118, 120), 1, 120, -1, true);
    expect(next).toEqual({ pct: 100, done: true });
    expect(stepSpeedHeld(104, -1, null, 1, true)).toEqual({ pct: 100, done: true });
  });

  it('vindo de cima, a repetição também para no original', () => {
    expect(stepSpeedHeld(bpmToPct(121, 120), -1, 120, 1)).toEqual({ pct: 100, done: true });
  });

  it('saindo do original anda até o limite', () => {
    expect(stepSpeedHeld(100, 1, null, 0)).toEqual({ pct: 105, done: false });
    expect(stepSpeedHeld(145, 1, null, 0)).toEqual({ pct: 150, done: true });
    expect(stepSpeedHeld(55, -1, null, 0)).toEqual({ pct: 50, done: true });
  });
});

describe('teclas de velocidade (#249)', () => {
  it('a tecla está ativa quando toca o mesmo BPM', () => {
    expect(speedKeyActive(80, bpmToPct(96, 120), 120)).toBe(true);
    expect(speedKeyActive(80, bpmToPct(97, 120), 120)).toBe(false);
    expect(speedKeyActive(100, 100, 120)).toBe(true);
  });

  it('sem BPM compara o % inteiro', () => {
    expect(speedKeyActive(70, 70.2, null)).toBe(true);
    expect(speedKeyActive(70, 72, null)).toBe(false);
  });

  it('só mostra o "% do original" quando nenhuma tecla bate', () => {
    expect(onSpeedKey(bpmToPct(108, 120), 120)).toBe(true);
    expect(onSpeedKey(bpmToPct(105, 120), 120)).toBe(false);
    expect(onSpeedKey(88, null)).toBe(false);
    expect(SPEED_KEYS).toEqual([60, 70, 80, 90, 100]);
  });
});
