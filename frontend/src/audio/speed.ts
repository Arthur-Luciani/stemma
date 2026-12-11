/**
 * Velocidade de treino (#212, ADR 0033): % do andamento original ↔ BPM, em funções puras.
 * A música sempre abre em 100%; o engine só conhece a taxa (`pct / 100`).
 */

export const MIN_SPEED_PCT = 50;
export const MAX_SPEED_PCT = 150;
/** Acima disto aparece o aviso leve de qualidade (o teto será revisto no teste de ouvido). */
export const WARN_SPEED_PCT = 130;
export const ORIGINAL_SPEED_PCT = 100;
/** Passo do − e + quando não há BPM medido (só %). */
export const PCT_STEP = 5;

export const clampPct = (pct: number): number =>
  Math.min(Math.max(pct, MIN_SPEED_PCT), MAX_SPEED_PCT);

/** Taxa do `<audio>` para uma velocidade em %. */
export const pctToRate = (pct: number): number => clampPct(pct) / 100;

/** Velocidade inteira, a que o slider e o texto mostram. */
export const roundPct = (pct: number): number => Math.round(clampPct(pct));

/** Está no original (100%), como o usuário vê (arredondado). */
export const isOriginal = (pct: number): boolean => roundPct(pct) === ORIGINAL_SPEED_PCT;

/** Acima do limite em que a qualidade do time-stretch começa a cair. */
export const isFast = (pct: number): boolean => roundPct(pct) > WARN_SPEED_PCT;

/**
 * O BPM de referência (o "original 120"): o medido, arredondado. Toda conta em BPM parte dele,
 * para a tela mostrar `110% · original 120` e `132 BPM` e fechar certinho.
 */
export const referenceBpm = (bpm: number): number => Math.max(1, Math.round(bpm));

/** BPM inteiro que a velocidade `pct` toca. */
export function pctToBpm(pct: number, bpm: number): number {
  return Math.round((referenceBpm(bpm) * clampPct(pct)) / 100);
}

/** Velocidade (%) que toca `target` BPM, dentro de 50–150%. */
export function bpmToPct(target: number, bpm: number): number {
  return clampPct((target / referenceBpm(bpm)) * 100);
}

/** A faixa do slider em BPM: de 50% a 150% do original (os rótulos "60 · 120 · 180"). */
export function bpmBounds(bpm: number): { min: number; original: number; max: number } {
  return {
    min: pctToBpm(MIN_SPEED_PCT, bpm),
    original: referenceBpm(bpm),
    max: pctToBpm(MAX_SPEED_PCT, bpm),
  };
}

/**
 * O − e o + do número grande: 1 BPM por vez com BPM; 5% por vez sem ele (cai no múltiplo de 5
 * mais próximo na direção do passo).
 */
export function stepSpeed(pct: number, direction: 1 | -1, bpm: number | null): number {
  if (bpm === null) {
    const current = roundPct(pct);
    const next =
      direction > 0
        ? (Math.floor(current / PCT_STEP) + 1) * PCT_STEP
        : (Math.ceil(current / PCT_STEP) - 1) * PCT_STEP;
    return clampPct(next);
  }
  const target = pctToBpm(pct, bpm) + direction;
  // Alguns BPM caem entre dois % inteiros (um BPM é ~0,8% de 120): o passo nunca empaca.
  const next = bpmToPct(target, bpm);
  if (direction > 0 && roundPct(next) <= roundPct(pct)) return clampPct(roundPct(pct) + 1);
  if (direction < 0 && roundPct(next) >= roundPct(pct)) return clampPct(roundPct(pct) - 1);
  return next;
}
