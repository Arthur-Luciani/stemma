import { useMemo, useRef } from 'react';

import type { Stem, StemPeaks } from '../../api/types';
import { effectiveGains, type Loop } from '../../audio/mixLogic';
import { STEMS } from '../../audio/stems';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import type { StemsMix } from './mixState';
import styles from './MixWaveform.module.css';
import { mixPeaks } from '../../audio/peaks';
import { useTimelineGesture } from './timeline';
import { Waveform } from './Waveform';

interface MixWaveformProps {
  peaks: Partial<Record<Stem, StemPeaks>>;
  stems: StemsMix;
  /** Loop (o trecho ativo, na tela de Trechos), destacado na onda. */
  loop?: Loop | null;
  /** Começo de cada trecho (s): divisões finas na onda (mixer simples). */
  marks?: readonly number[];
  duration: number;
  onSeek: (seconds: number) => void;
  /** Posição sob o dedo enquanto arrasta (`null` ao soltar). */
  onScrub?: (seconds: number | null) => void;
  /** Mostra as etiquetas A e B nas bordas do loop. */
  markers?: boolean;
  /** Cursor com alça embaixo e onda em tinta (mixer simples). */
  grip?: boolean;
  /** Rótulo acessível (padrão: "Waveform"). */
  label?: string;
  className?: string;
}

/**
 * Waveform única do mix (celular): reflete os níveis atuais. Toque faz seek; arrastar move só
 * o cursor e o seek acontece ao soltar (o loop é o trecho ativo, ADR 0022).
 */
export function MixWaveform({
  peaks,
  stems,
  loop = null,
  marks,
  duration,
  onSeek,
  onScrub,
  markers = false,
  grip = false,
  label = strings.mixer.waveform,
  className,
}: MixWaveformProps) {
  const root = useRef<HTMLDivElement>(null);
  const mixed = useMemo(() => {
    const byStem: Partial<Record<Stem, readonly number[]>> = {};
    for (const stem of STEMS) {
      const p = peaks[stem];
      if (p) byStem[stem] = p.peaks;
    }
    return mixPeaks(byStem, effectiveGains(stems));
  }, [peaks, stems]);
  const { handlers } = useTimelineGesture({
    duration,
    onSeek,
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
  const shown = loop;

  return (
    <div
      ref={root}
      className={cx(styles.mix, grip && styles.grip, className)}
      role="group"
      aria-label={label}
      {...handlers}
    >
      <Waveform
        className={styles.wave}
        tone={grip ? 'ink' : 'mix'}
        peaks={mixed.length > 0 ? mixed : undefined}
        duration={duration}
        loop={shown}
      />
      {duration > 0 &&
        marks?.map((at) => (
          <span
            key={at}
            className={styles.mark}
            style={{ left: `${String((at / duration) * 100)}%` }}
            aria-hidden="true"
          />
        ))}
      {grip && <span className={styles.handle} aria-hidden="true" />}
      {markers && shown && duration > 0 && (
        <>
          <span
            className={styles.marker}
            style={{ left: `${String((shown.a / duration) * 100)}%` }}
          >
            A
          </span>
          <span
            className={styles.marker}
            style={{ left: `${String((shown.b / duration) * 100)}%` }}
          >
            B
          </span>
        </>
      )}
    </div>
  );
}
