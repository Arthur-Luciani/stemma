import { useMemo, useRef } from 'react';

import type { Stem, StemPeaks } from '../../api/types';
import { lockToLoop, type Loop } from '../../audio/mixLogic';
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
  duration: number;
  /** O trecho que vai tocar (o loop, ou o começo do rascunho): o resto da onda apaga. */
  lit?: Loop | null;
  /** Rascunho: o aceso vai do começo (`lit.a`) até esta posição (o cursor). */
  litTo?: (() => number) | null;
  /**
   * Trava do cursor (ADR 0027): com o loop, tocar ou arrastar fica dentro dele; fora, o cursor
   * vai à ponta mais perto e `onOutside` avisa (a saída pulsa). Os Trechos não travam.
   */
  lock?: Loop | null;
  onOutside?: () => void;
  /** Rótulo da onda para o leitor de tela. */
  label?: string;
  /** Linhas de LED; sem elas, a onda preenche a altura que sobra (deitado). */
  rows?: number;
  onSeek: (seconds: number) => void;
  /** Posição sob o dedo enquanto arrasta (`null` ao soltar). */
  onScrub?: (seconds: number | null) => void;
  className?: string;
}

/**
 * A onda do visor do mixer simples, da Mixagem e dos Trechos (`R18-Mixer`, ADR 0026 e 0027): a
 * pilha dos 4 stems em LED, com o brilho seguindo a mixagem ao vivo (a forma nunca muda) e, com
 * loop, acesa só no trecho. Por cima, o cursor contínuo com a alça embaixo; sem outras marcas.
 * Tudo segue `--progress` (o `usePlayhead`), sem re-render. Tocar faz seek; arrastar move só o
 * cursor e o seek acontece ao soltar. O tempo vai da borda do primeiro LED à do último.
 */
export function VisorWave({
  peaks,
  stems,
  duration,
  lit = null,
  litTo = null,
  lock = null,
  onOutside,
  label = strings.mixer.simple.wave,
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
    onSeek: (seconds) => {
      const locked = lockToLoop(seconds, lock);
      if (locked.outside) onOutside?.();
      onSeek(locked.position);
    },
    inset: LED_PAD,
    // Enquanto arrasta, o cursor segue o dedo (CSS var no próprio elemento, sem re-render).
    onScrub: (raw) => {
      const seconds = raw === null ? null : lockToLoop(raw, lock).position;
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
      aria-label={label}
      data-visor-wave
      {...handlers}
    >
      <div className={styles.box} data-passage="wave">
        <LedWave
          mode="stack"
          className={styles.wave}
          peaks={map}
          brightness={waveBrightness(stems)}
          loop={lit}
          litTo={litTo}
          duration={duration}
          rows={rows}
        />
        <span className={styles.cursor} aria-hidden="true" />
        <span className={styles.grip} aria-hidden="true" />
      </div>
    </div>
  );
}
