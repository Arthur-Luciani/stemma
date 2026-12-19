import { useMemo, useRef, type CSSProperties } from 'react';

import type { Rudiment } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { useElementWidth } from './hooks';
import {
  BEATS_PER_BAR,
  buildTrack,
  rowLayout,
  SHEET_WIDTH,
  stickingText,
  type Slot,
} from './rudiment';
import styles from './SequenceSheet.module.css';

/** Altura de uma linha (número do tempo + nota de 48) e o vão entre linhas. */
export const SEQUENCE_ROW = 66;
export const SEQUENCE_GAP = 6;

function Cell({ slot }: { slot: Slot }) {
  if (slot.rest) {
    return (
      <span className={cx(styles.cell, styles.rest)}>
        <span className={styles.dash} />
      </span>
    );
  }
  return (
    <span className={cx(styles.cell, slot.accent && styles.accent)}>
      {slot.grace && <span className={styles.grace}>{slot.grace}</span>}
      {slot.hand}
      {slot.buzz && <span className={styles.buzz}>z</span>}
    </span>
  );
}

/**
 * A sequência em letras grandes (#292, protótipo): R e L agrupados por tempo, com o número do tempo
 * em cima; acento em caixa cheia, enfeite pequeno no canto, pausa tracejada. O rudimento se repete
 * até encher os compassos da tentativa, e a folha mostra as primeiras `rows` linhas.
 */
export function SequenceSheet({
  rudiment,
  bars,
  rows,
}: {
  rudiment: Rudiment;
  bars: number;
  rows: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, SHEET_WIDTH);
  const { beats, cell } = rowLayout(rudiment.grade, width);
  const lines = useMemo(() => {
    const track = buildTrack(rudiment, bars);
    const per = beats * rudiment.grade;
    const out: { beat: number; slots: Slot[] }[][] = [];
    for (let i = 0; i < track.length && out.length < rows; i += per) {
      const groups: { beat: number; slots: Slot[] }[] = [];
      for (const s of track.slice(i, i + per)) {
        const g = groups.at(-1);
        if (g?.beat === s.beat) g.slots.push(s);
        else groups.push({ beat: s.beat, slots: [s] });
      }
      out.push(groups);
    }
    return out;
  }, [rudiment, bars, beats, rows]);
  const height = rows * SEQUENCE_ROW + (rows - 1) * SEQUENCE_GAP;

  return (
    <div className={styles.sheet}>
      <div
        ref={ref}
        className={styles.viewport}
        style={{ height, '--cell': `${String(cell)}px` } as CSSProperties}
        role="img"
        aria-label={strings.practice.rudiment.sequenceLabel(stickingText(rudiment), bars)}
      >
        {lines.map((groups, li) => (
          <div key={li} className={styles.line} aria-hidden="true">
            {groups.map((g) => (
              <span key={g.beat} className={styles.beat}>
                <span className={styles.beatNum}>{(g.beat % BEATS_PER_BAR) + 1}</span>
                <span className={styles.cells}>
                  {g.slots.map((s) => (
                    <Cell key={s.k} slot={s} />
                  ))}
                </span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
