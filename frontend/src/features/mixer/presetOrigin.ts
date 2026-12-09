import { useState } from 'react';

import type { MixPreset } from '../../api/types';

/**
 * O preset de onde veio o Personalizado (o último aplicado): a tecla dele fica tracejada na
 * Mixagem. É lembrado só na tela (o preset continua derivado do mix, ADR 0018), no `MixerScreen`.
 */
export function usePresetOrigin(preset: MixPreset | null): MixPreset | null {
  const [origin, setOrigin] = useState<MixPreset | null>(preset);
  if (preset !== null && preset.id !== origin?.id) setOrigin(preset);
  return preset !== null && preset.id !== origin?.id ? preset : origin;
}
