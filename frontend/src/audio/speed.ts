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

/** Passo da repetição "rápida" do − e do + (depois de segurar um bom tempo): 5 BPM, ou 10% sem BPM. */
const FAST_BPM_STEP = 5;
const FAST_PCT_STEPS = 2;

/** De que lado do original a velocidade está: −1 abaixo, 0 no original, 1 acima. */
export const speedSide = (pct: number): -1 | 0 | 1 =>
  Math.sign(roundPct(pct) - ORIGINAL_SPEED_PCT) as -1 | 0 | 1;

/**
 * O − e o + do número grande: 1 BPM por vez com BPM; 5% por vez sem ele (cai no múltiplo de 5
 * mais próximo na direção do passo). `fast` é a repetição de quem segura o botão por mais de 1,5 s
 * (#249): 5 BPM, ou 10%, cada vez.
 */
export function stepSpeed(
  pct: number,
  direction: 1 | -1,
  bpm: number | null,
  fast = false,
): number {
  if (bpm === null) {
    const once = (from: number): number => {
      const current = roundPct(from);
      return clampPct(
        direction > 0
          ? (Math.floor(current / PCT_STEP) + 1) * PCT_STEP
          : (Math.ceil(current / PCT_STEP) - 1) * PCT_STEP,
      );
    };
    let next = once(pct);
    for (let i = 1; fast && i < FAST_PCT_STEPS; i += 1) next = once(next);
    return next;
  }
  const current = pctToBpm(pct, bpm);
  // Rápido: de 5 em 5, caindo nos múltiplos de 5 (96 → 100, 100 → 105).
  const target = fast
    ? Math.round((current + direction * FAST_BPM_STEP) / FAST_BPM_STEP) * FAST_BPM_STEP
    : current + direction;
  // Alguns BPM caem entre dois % inteiros (um BPM é ~0,8% de 120): o passo nunca empaca.
  const next = bpmToPct(target, bpm);
  if (direction > 0 && roundPct(next) <= roundPct(pct)) return clampPct(roundPct(pct) + 1);
  if (direction < 0 && roundPct(next) >= roundPct(pct)) return clampPct(roundPct(pct) - 1);
  return next;
}

/** O resultado de um passo de quem segura o − ou o +: a velocidade nova e se a repetição acabou. */
export interface HeldStep {
  pct: number;
  done: boolean;
}

/**
 * Um passo de quem **segura** o − ou o + (ou [ e ]): igual ao `stepSpeed`, mas parando no original
 * (#249). `side` é o lado em que a velocidade estava quando o toque começou: vindo de baixo ou de
 * cima, a repetição não passa do 100% (soltar e tocar de novo passa); saindo do 100%, anda até o
 * limite (150% para cima, 50% para baixo). `done` diz que a repetição acabou.
 */
export function stepSpeedHeld(
  pct: number,
  direction: 1 | -1,
  bpm: number | null,
  side: -1 | 0 | 1,
  fast = false,
): HeldStep {
  if (side !== 0 && isOriginal(pct)) return { pct: ORIGINAL_SPEED_PCT, done: true };
  const next = stepSpeed(pct, direction, bpm, fast);
  if (side !== 0 && (isOriginal(next) || speedSide(next) !== speedSide(pct))) {
    return { pct: ORIGINAL_SPEED_PCT, done: true };
  }
  const limit = direction > 0 ? MAX_SPEED_PCT : MIN_SPEED_PCT;
  return { pct: next, done: roundPct(next) === limit };
}

/** As teclas de velocidade do Treino (#249), em % do original; a última é "voltar ao original". */
export const SPEED_KEYS = [60, 70, 80, 90, 100] as const;

/** A tecla `key` (%) está ativa na velocidade `pct`: o mesmo BPM com BPM medido, o mesmo % sem. */
export function speedKeyActive(key: number, pct: number, bpm: number | null): boolean {
  return bpm === null ? roundPct(pct) === key : pctToBpm(pct, bpm) === pctToBpm(key, bpm);
}

/** Alguma das teclas bate com a velocidade (senão o painel mostra "88% do original"). */
export const onSpeedKey = (pct: number, bpm: number | null): boolean =>
  SPEED_KEYS.some((key) => speedKeyActive(key, pct, bpm));
