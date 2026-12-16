/**
 * "Subir aos poucos" (#213, #249): a velocidade sobe um passo a cada volta do loop, da velocidade
 * escolhida até o original (100%); a rampa nunca passa dele e não tem fim configurável. Funções
 * puras; quem aplica a cada volta é o AudioEngine. A configuração é em BPM (ou em %, quando a
 * música não tem BPM medido); a conta parte do BPM de referência de `speed.ts`.
 */
import { bpmToPct, clampPct, ORIGINAL_SPEED_PCT, pctToBpm, referenceBpm, roundPct } from './speed';

export interface Ramp {
  /** O BPM medido da música; `null` = a rampa é em % do original. */
  bpm: number | null;
  /** Onde a primeira volta toca, em BPM (ou %): a velocidade escolhida. */
  start: number;
  /** Quanto sobe a cada volta, em BPM (ou %). */
  step: number;
  /** Onde para: o original (o BPM de referência, ou 100%). */
  end: number;
}

/** Os passos que o Treino oferece, por volta (em BPM, ou em % sem BPM medido). */
export const RAMP_STEPS = [2, 5, 10] as const;

/** O fim da rampa, na unidade dela: o original. */
export function rampTarget(bpm: number | null): number {
  return bpm === null ? ORIGINAL_SPEED_PCT : referenceBpm(bpm);
}

/** Velocidade (%) de um valor da rampa. */
export function rampUnitsToPct(units: number, bpm: number | null): number {
  return bpm === null ? clampPct(units) : bpmToPct(units, bpm);
}

/** O valor da rampa (BPM ou %) que a velocidade `pct` toca. */
export function pctToRampUnits(pct: number, bpm: number | null): number {
  return bpm === null ? roundPct(pct) : pctToBpm(pct, bpm);
}

/**
 * A rampa que sai da velocidade `pct` até o original, com o passo `step`. `null` quando a
 * velocidade já é o original ou mais (não há para onde subir).
 */
export function makeRamp(pct: number, step: number, bpm: number | null): Ramp | null {
  if (roundPct(pct) >= ORIGINAL_SPEED_PCT) return null;
  const unit = bpm === null ? null : referenceBpm(bpm);
  const end = rampTarget(unit);
  const start = Math.min(pctToRampUnits(pct, unit), end - 1);
  return { bpm: unit, start, step, end };
}

/**
 * A rampa depois de o usuário mexer na velocidade (tecla, − e +, atalhos): recomeça da velocidade
 * nova; no original ou acima, acaba (`null`). Sem mudança, devolve a mesma.
 */
export function rebaseRamp(ramp: Ramp, pct: number): Ramp | null {
  if (roundPct(pct) >= ORIGINAL_SPEED_PCT) return null;
  const start = Math.min(pctToRampUnits(pct, ramp.bpm), ramp.end - 1);
  return start === ramp.start ? ramp : { ...ramp, start };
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
