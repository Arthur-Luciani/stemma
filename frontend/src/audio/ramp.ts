/**
 * "Subir aos poucos" (#213): a velocidade sobe um passo a cada volta do loop até o alvo. Funções
 * puras; quem aplica a cada volta é o AudioEngine. A configuração é em BPM (ou em %, quando a
 * música não tem BPM medido); a conta parte do BPM de referência de `speed.ts`.
 */
import {
  bpmToPct,
  clampPct,
  MAX_SPEED_PCT,
  MIN_SPEED_PCT,
  pctToBpm,
  referenceBpm,
  roundPct,
} from './speed';

export interface Ramp {
  /** O BPM medido da música; `null` = a rampa é em % do original. */
  bpm: number | null;
  /** Onde a primeira volta toca, em BPM (ou %). */
  start: number;
  /** Quanto sobe a cada volta, em BPM (ou %). */
  step: number;
  /** Onde para (pode passar do original). */
  end: number;
}

/** Passo do − e + do "Começa em" e do "Para em". */
export const RAMP_EDGE_STEP = 5;
export const RAMP_DEFAULT_STEP = 5;

/** Os limites da rampa: de 50% a 150% do original, em BPM (ou em %). */
export function rampBounds(bpm: number | null): { min: number; max: number } {
  if (bpm === null) return { min: MIN_SPEED_PCT, max: MAX_SPEED_PCT };
  const ref = referenceBpm(bpm);
  return { min: Math.ceil(ref * 0.5), max: Math.floor(ref * 1.5) };
}

/** Os limites do passo por volta e o quanto o − e o + mexem nele. */
export function rampStepBounds(bpm: number | null): { min: number; max: number; unit: number } {
  return bpm === null ? { min: 1, max: 15, unit: 5 } : { min: 1, max: 10, unit: 1 };
}

/** Garante uma rampa possível: dentro de 50–150%, com o início antes do fim. */
export function normalizeRamp(ramp: Ramp): Ramp {
  const { min, max } = rampBounds(ramp.bpm);
  const bounds = rampStepBounds(ramp.bpm);
  const step = Math.min(Math.max(Math.round(ramp.step), bounds.min), bounds.max);
  const end = Math.min(Math.max(Math.round(ramp.end), min), max);
  const start = Math.min(Math.max(Math.round(ramp.start), min), Math.max(min, end - step));
  return { bpm: ramp.bpm, start, step, end };
}

/** O padrão do protótipo: 100 → 135 BPM, +5 por volta (70 → 110%, sem BPM), dentro dos limites. */
export function defaultRamp(bpm: number | null): Ramp {
  return normalizeRamp(
    bpm === null
      ? { bpm, start: 70, step: RAMP_DEFAULT_STEP, end: 110 }
      : { bpm: referenceBpm(bpm), start: 100, step: RAMP_DEFAULT_STEP, end: 135 },
  );
}

/** Velocidade (%) de um valor da rampa. */
export function rampUnitsToPct(units: number, bpm: number | null): number {
  return bpm === null ? clampPct(units) : bpmToPct(units, bpm);
}

/** O valor da rampa (BPM ou %) que a velocidade `pct` toca. */
export function pctToRampUnits(pct: number, bpm: number | null): number {
  return bpm === null ? roundPct(pct) : pctToBpm(pct, bpm);
}

/** A velocidade (%) da primeira volta. */
export function rampStartPct(ramp: Ramp): number {
  return rampUnitsToPct(ramp.start, ramp.bpm);
}

/**
 * A velocidade (%) da próxima volta: sobe um passo a partir da de agora e para no alvo.
 * `null` quando já está no alvo (ou acima), ou seja, nada a mudar.
 */
export function nextRampPct(pct: number, ramp: Ramp): number | null {
  const current = pctToRampUnits(pct, ramp.bpm);
  if (current >= ramp.end) return null;
  return rampUnitsToPct(Math.min(ramp.end, current + ramp.step), ramp.bpm);
}

/** Quantas voltas até chegar ao alvo, a partir do início ("7 voltas"). */
export function rampLaps(ramp: Ramp): number {
  return Math.max(0, Math.ceil((ramp.end - ramp.start) / ramp.step));
}
