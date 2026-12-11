import { isOriginal, pctToBpm, roundPct } from '../../audio/speed';

/** `?treino=1`: o painel Treino aberto (na URL, o back do Android fecha). */
export const TRAINING_PARAM = 'treino';

/** O resumo do botão Treino: o BPM (ou %) alvo quando fora do original; `null` no original. */
export function trainingSummary(pct: number, bpm: number | null): string | null {
  if (isOriginal(pct)) return null;
  return bpm === null ? `${String(roundPct(pct))}%` : `${String(pctToBpm(pct, bpm))} BPM`;
}
