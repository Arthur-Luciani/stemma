import { useRef } from 'react';

import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './SeekBar.module.css';
import { useTimelineGesture } from './timeline';

interface SeekBarProps {
  duration: number;
  onSeek: (seconds: number) => void;
  /** Posição sob o dedo enquanto arrasta (`null` ao soltar). */
  onScrub?: (seconds: number | null) => void;
  className?: string;
}

/**
 * Barra de progresso fina (Mixagem): o preenchimento segue o `--progress` do `usePlayhead`.
 * Toque faz seek; arrastar move só o cursor e o seek acontece ao soltar, como na onda.
 */
export function SeekBar({ duration, onSeek, onScrub, className }: SeekBarProps) {
  const root = useRef<HTMLDivElement>(null);
  const { handlers } = useTimelineGesture({
    duration,
    onSeek,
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
      role="group"
      aria-label={strings.mixer.mixing.progress}
      className={cx(styles.bar, className)}
      {...handlers}
    >
      <span className={styles.track} />
      <span className={styles.fill} />
      <span className={styles.head} />
    </div>
  );
}
