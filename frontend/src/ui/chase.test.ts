import { CHASE_MS, CHASE_STEP, chase } from './chase';

describe('chase ("nada pula", ADR 0026)', () => {
  it('nunca anda mais de uma linha (1/16) a cada 75 ms', () => {
    expect(chase(0, 1, CHASE_MS)).toBeCloseTo(CHASE_STEP);
    expect(chase(0, 1, CHASE_MS / 3)).toBeCloseTo(CHASE_STEP / 3);
  });

  it('um salto de 0 para 100% vira ~1,2 s de preenchimento, sem pular', () => {
    let shown = 0;
    let steps = 0;
    while (shown < 1) {
      const next = chase(shown, 1, CHASE_MS);
      expect(next - shown).toBeLessThanOrEqual(CHASE_STEP + 1e-9);
      shown = next;
      steps++;
    }
    expect(steps).toBe(16);
    expect(steps * CHASE_MS).toBe(1200);
  });

  it('chega no alvo sem passar dele, e também desce (a cancelada conta até 0)', () => {
    expect(chase(0.98, 1, CHASE_MS)).toBe(1);
    expect(chase(0.4, 0, CHASE_MS)).toBeCloseTo(0.4 - CHASE_STEP);
    expect(chase(0.03, 0, CHASE_MS)).toBe(0);
    expect(chase(0.5, 0.5, 1000)).toBe(0.5);
  });
});
