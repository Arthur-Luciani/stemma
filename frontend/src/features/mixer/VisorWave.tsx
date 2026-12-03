import { useMemo, useRef } from 'react';

import type { Stem, StemPeaks } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { LedWave } from '../../ui/LedWave';
import { LED_PAD } from '../../ui/waveGrid';
import type { StemsMix } from './mixState';
import { useTimelineGesture } from './timeline';
import styles from './VisorWave.module.css';
import { stemPeaksMap, waveBrightness } from './waveBrightness';

interface VisorWaveProps {
  peaks: Partial<Record<Stem, StemPeaks>>;
  stems: StemsMix;
  /** Começo de cada trecho (s): as marcas acima da onda. */
  marks?: readonly number[];
  duration: number;
  /** Linhas de LED; sem elas, a onda preenche a altura que sobra (deitado). */
  rows?: number;
  onSeek: (seconds: number) => void;
  /** Posição sob o dedo enquanto arrasta (`null` ao soltar). */
  onScrub?: (seconds: number | null) => void;
  className?: string;
}

/**
 * A onda do visor do mixer simples e da Mixagem (`R18-Mixer`, ADR 0026): a pilha dos 4 stems em
 * LED, com o brilho seguindo a mixagem ao vivo (a forma nunca muda). Por cima, o cursor contínuo
 * com a alça embaixo; acima, as marcas dos trechos; embaixo, a régua fina do tocado. Tudo segue
 * `--progress` (o `usePlayhead`), sem re-render. Tocar faz seek; arrastar move só o cursor e o
 * seek acontece ao soltar. O tempo vai da borda do primeiro LED à do último, como o cursor.
 */
export function VisorWave({
  peaks,
  stems,
  marks,
  duration,
  rows,
  onSeek,
  onScrub,
  className,
}: VisorWaveProps) {
  const root = useRef<HTMLDivElement>(null);
  // Mesma referência entre renders (o `usePeaks` monta um objeto novo a cada vez).
  const { vocals, drums, bass, other } = peaks;
  const map = useMemo(
    () => stemPeaksMap({ vocals, drums, bass, other }),
    [vocals, drums, bass, other],
  );
  const { handlers } = useTimelineGesture({
    duration,
    onSeek,
    inset: LED_PAD,
    // Enquanto arrasta, o cursor segue o dedo (CSS var no próprio elemento, sem re-render).
    onScrub: (seconds) => {
      const el = root.current;
      if (el) {
        if (seconds === null || !(duration > 0)) el.style.removeProperty('--progress');
        else el.style.setProperty('--progress', String(seconds / duration));
      }
      onScrub?.(seconds);
    },
  });

  return (
    <div
      ref={root}
      className={cx(styles.visorWave, rows === undefined && styles.fill, className)}
      role="group"
      aria-label={strings.mixer.simple.wave}
      data-visor-wave
      {...handlers}
    >
      <div className={styles.box} data-passage="wave">
        <LedWave
          mode="stack"
          className={styles.wave}
          peaks={map}
          brightness={waveBrightness(stems)}
          rows={rows}
        />
        {duration > 0 &&
          marks?.map((at) => (
            <span
              key={at}
              className={styles.mark}
              style={{ '--at': String(Math.min(1, Math.max(0, at / duration))) } as never}
              aria-hidden="true"
            />
          ))}
        <span className={styles.cursor} aria-hidden="true" />
        <span className={styles.grip} aria-hidden="true" />
      </div>
      <span className={styles.ruler} aria-hidden="true">
        <span className={styles.played} />
      </span>
    </div>
  );
}
