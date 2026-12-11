import {
  defaultRamp,
  nextRampPct,
  normalizeRamp,
  rampBounds,
  rampLaps,
  rampStartPct,
  type Ramp,
} from './ramp';

const ramp = (over: Partial<Ramp> = {}): Ramp => ({
  bpm: 120,
  start: 100,
  step: 5,
  end: 135,
  ...over,
});

describe('rampa de velocidade (#213)', () => {
  it('o padrão é o do protótipo: 100 → 135 BPM, +5 por volta (70 → 110%, sem BPM)', () => {
    expect(defaultRamp(120)).toEqual({ bpm: 120, start: 100, step: 5, end: 135 });
    expect(defaultRamp(null)).toEqual({ bpm: null, start: 70, step: 5, end: 110 });
  });

  it('o padrão cabe em músicas lentas e rápidas (50–150% do original)', () => {
    // 82 BPM: de 41 a 123.
    expect(defaultRamp(82)).toEqual({ bpm: 82, start: 100, step: 5, end: 123 });
    // 60 BPM: de 30 a 90; o começo recua para sobrar uma volta.
    expect(defaultRamp(60)).toEqual({ bpm: 60, start: 85, step: 5, end: 90 });
    expect(rampBounds(120)).toEqual({ min: 60, max: 180 });
  });

  it('a primeira volta toca no BPM inicial', () => {
    expect(rampStartPct(ramp())).toBeCloseTo((100 / 120) * 100);
    expect(rampStartPct(ramp({ bpm: null, start: 70 }))).toBe(70);
  });

  it('sobe um passo por volta e para no alvo (sem passar dele)', () => {
    const r = ramp({ start: 100, step: 5, end: 112 });
    let pct = rampStartPct(r);
    const seen: number[] = [];
    for (let lap = 0; lap < 6; lap += 1) {
      const next = nextRampPct(pct, r);
      if (next === null) break;
      pct = next;
      seen.push(Math.round((pct * 120) / 100));
    }
    expect(seen).toEqual([105, 110, 112]);
    expect(nextRampPct(pct, r)).toBeNull();
  });

  it('o alvo pode passar do original', () => {
    const r = ramp({ start: 110, step: 10, end: 150 });
    expect(Math.round((nextRampPct(rampStartPct(r), r) ?? 0) * 1.2)).toBe(120);
  });

  it('já no alvo (ou acima, por ajuste manual) não muda nada', () => {
    expect(nextRampPct(150, ramp({ end: 135 }))).toBeNull();
    expect(nextRampPct((135 / 120) * 100, ramp())).toBeNull();
  });

  it('em %, sobe de 5 em 5 e respeita o teto de 150%', () => {
    const r: Ramp = { bpm: null, start: 70, step: 5, end: 110 };
    expect(nextRampPct(70, r)).toBe(75);
    expect(nextRampPct(108, { ...r, end: 150, step: 15 })).toBe(123);
    expect(nextRampPct(145, { ...r, end: 150, step: 15 })).toBe(150);
  });

  it('conta as voltas até o alvo', () => {
    expect(rampLaps(ramp())).toBe(7);
    expect(rampLaps(ramp({ end: 112 }))).toBe(3);
  });

  it('normalizar mantém início < fim e tudo dentro de 50–150%', () => {
    expect(normalizeRamp(ramp({ start: 10, end: 500, step: 99 }))).toEqual({
      bpm: 120,
      start: 60,
      step: 10,
      end: 180,
    });
    expect(normalizeRamp(ramp({ start: 135, end: 100, step: 5 })).start).toBe(95);
  });
});
