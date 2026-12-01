import type { MixPreset } from '../../api/types';
import { STEMS, stemColorVar } from '../../audio/stems';
import { cx } from '../../ui/cx';
import { presetLevel } from './presetText';
import styles from './PresetBars.module.css';

interface PresetBarsProps {
  preset: Pick<MixPreset, 'stems'>;
  /** `md`: 30px (teclas e listas). `sm`: 24px (pílulas e linhas do PC). */
  size?: 'md' | 'sm';
  /** Apagada ("ainda não"): as barras em cinza, no esqueleto da música processando (#92). */
  muted?: boolean;
  className?: string;
}

/**
 * Identidade do preset (ADR 0023): 4 mini-barras com o volume que se ouve de cada stem, nas
 * cores dos stems. Mudo, ou calado por um solo de outro stem, é um traço no pé. Decorativa: o
 * nome identifica o preset para o leitor de tela.
 */
export function PresetBars({ preset, size = 'md', muted, className }: PresetBarsProps) {
  const levels = STEMS.map((stem) => presetLevel(preset.stems, stem));
  const anySolo = levels.some((l) => l.solo);
  return (
    <span
      aria-hidden="true"
      className={cx(styles.box, styles[size], muted && styles.muted, className)}
    >
      {STEMS.map((stem, i) => {
        const level = levels[i] ?? presetLevel(preset.stems, stem);
        const silent = level.mute || (anySolo && !level.solo);
        return (
          <span
            key={stem}
            data-silent={silent || undefined}
            className={cx(styles.bar, silent && styles.silent)}
            style={
              {
                '--stem': stemColorVar(stem),
                '--level': silent ? undefined : String(level.volume / 100),
              } as never
            }
          />
        );
      })}
    </span>
  );
}
