import { isOriginal, pctToBpm, roundPct } from '../../audio/speed';

/** `?treino=1`: o painel Treino aberto (na URL, o back do Android fecha). */
export const TRAINING_PARAM = 'treino';

/**
 * O resumo do botão Treino: o BPM (ou %) de agora quando fora do original, com "↑" enquanto a
 * velocidade sobe aos poucos ("132 BPM ↑", #213); `null` no original sem rampa.
 */
export function trainingSummary(pct: number, bpm: number | null, rising = false): string | null {
  if (!rising && isOriginal(pct)) return null;
  const speed = bpm === null ? `${String(roundPct(pct))}%` : `${String(pctToBpm(pct, bpm))} BPM`;
  return rising ? `${speed} ↑` : speed;
}
