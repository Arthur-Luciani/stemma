import { makeRamp, nextRampPct, rampLaps, rampTarget, rebaseRamp, type Ramp } from './ramp';

const ramp = (over: Partial<Ramp> = {}): Ramp => ({
  bpm: 120,
  start: 96,
  step: 5,
  end: 120,
  ...over,
});

describe('rampa de velocidade (#213, #249)', () => {
  it('sai da velocidade escolhida e vai até o original', () => {
    // 80% de 120 BPM = 96 BPM → 120 BPM (o original).
    expect(makeRamp(80, 5, 120)).toEqual({ bpm: 120, start: 96, step: 5, end: 120 });
    expect(rampTarget(120.4)).toBe(120);
  });

  it('sem BPM a rampa é em %, e o original é 100%', () => {
    expect(makeRamp(70, 10, null)).toEqual({ bpm: null, start: 70, step: 10, end: 100 });
    expect(rampTarget(null)).toBe(100);
  });

  it('no original ou acima não há rampa (nunca passa dele)', () => {
    expect(makeRamp(100, 5, 120)).toBeNull();
    expect(makeRamp(120, 5, 120)).toBeNull();
    expect(makeRamp(100, 5, null)).toBeNull();
  });

  it('sobe um passo por volta e para exatamente no original', () => {
    const r = ramp({ start: 108, step: 5 });
    let pct = (108 / 120) * 100;
    const seen: number[] = [];
    for (let lap = 0; lap < 6; lap += 1) {
      const next = nextRampPct(pct, r);
      if (next === null) break;
      pct = next;
      seen.push(Math.round((pct * 120) / 100));
    }
    expect(seen).toEqual([113, 118, 120]);
    expect(nextRampPct(pct, r)).toBeNull();
  });

  it('já no alvo (ou acima, por ajuste manual) não muda nada', () => {
    expect(nextRampPct(100, ramp())).toBeNull();
    expect(nextRampPct(130, ramp())).toBeNull();
  });

  it('conta as voltas até o original', () => {
    expect(rampLaps(ramp())).toBe(5);
    expect(rampLaps(ramp({ start: 110, step: 5 }))).toBe(2);
    expect(rampLaps(ramp({ start: 119, step: 5 }))).toBe(1);
  });

  it('mexer na velocidade recomeça a rampa dali; no original ela acaba', () => {
    const r = ramp();
    expect(rebaseRamp(r, (110 / 120) * 100)).toEqual({ ...r, start: 110 });
    expect(rebaseRamp(r, (96 / 120) * 100)).toBe(r);
    expect(rebaseRamp(r, 100)).toBeNull();
    expect(rebaseRamp(r, 120)).toBeNull();
  });

  it('o começo fica sempre abaixo do alvo (uma volta, no mínimo)', () => {
    // 99,5% de 120 BPM arredonda para 119,4 → 119.
    expect(makeRamp(99.4, 5, 120)?.start).toBe(119);
    expect(rampLaps(makeRamp(99.4, 5, 120) as Ramp)).toBe(1);
  });
});
