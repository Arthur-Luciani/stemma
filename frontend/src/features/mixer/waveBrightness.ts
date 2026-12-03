import type { Stem, StemPeaks } from '../../api/types';
import { effectiveGains } from '../../audio/mixLogic';
import { STEMS } from '../../audio/stems';
import type { StemPeaksMap } from '../../ui/waveGrid';
import type { StemsMix } from './mixState';

/**
 * O brilho de cada stem na onda em LED (ADR 0026): é o ganho que se ouve. Volume = brilho, mudo
 * = 0 (fantasma), fora do solo de outro = 0, e o solo deixa só ele aceso. É o mesmo cálculo do
 * `AudioEngine` (`effectiveGains`), então a luz apagada é sempre o som desligado. A forma da onda
 * nunca depende disto.
 */
export function waveBrightness(stems: StemsMix): Record<Stem, number> {
  return effectiveGains(stems);
}

/** Os peaks de cada stem no formato do `LedWave` (só os que já chegaram). */
export function stemPeaksMap(peaks: Partial<Record<Stem, StemPeaks>>): StemPeaksMap {
  const out: StemPeaksMap = {};
  for (const stem of STEMS) {
    const p = peaks[stem]?.peaks;
    if (p) out[stem] = p;
  }
  return out;
}
