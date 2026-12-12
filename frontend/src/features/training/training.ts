import type { Ramp } from '../../audio/ramp';
import { isOriginal, pctToBpm, roundPct } from '../../audio/speed';

/** `?treino=1`: o painel Treino aberto (na URL, o back do Android fecha). */
export const TRAINING_PARAM = 'treino';

/**
 * O resumo do botão Treino do PC: o BPM (ou %) de agora quando fora do original, com "↑" enquanto a
 * velocidade sobe aos poucos ("132 BPM ↑", #213); `null` no original sem rampa.
 */
export function trainingSummary(pct: number, bpm: number | null, rising = false): string | null {
  if (!rising && isOriginal(pct)) return null;
  const speed = bpm === null ? `${String(roundPct(pct))}%` : `${String(pctToBpm(pct, bpm))} BPM`;
  return rising ? `${speed} ↑` : speed;
}

/**
 * O resumo do puxador do celular (#229): só o que está ativo, "132 BPM · Clique" ou, com a rampa
 * de "subir aos poucos", "100 → 135 BPM" (a faixa que ela percorre, não a velocidade de agora).
 * `null` com tudo no original e sem clique.
 */
export function handleSummary(
  pct: number,
  bpm: number | null,
  ramp: Ramp | null,
  click: boolean,
): string | null {
  const parts: string[] = [];
  const unit = bpm === null ? '%' : ' BPM';
  if (ramp) parts.push(`${String(ramp.start)} → ${String(ramp.end)}${unit}`);
  else if (!isOriginal(pct)) {
    parts.push(bpm === null ? `${String(roundPct(pct))}%` : `${String(pctToBpm(pct, bpm))} BPM`);
  }
  if (click) parts.push('Clique');
  return parts.length > 0 ? parts.join(' · ') : null;
}
