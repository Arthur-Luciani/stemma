import type { CSSProperties, ReactNode } from 'react';

import { cx } from '../../ui/cx';
import styles from './AnalysisSheet.module.css';
import type { SheetItem } from './result';

/** Como a análise pinta uma casa: a barra de cima, o fundo, a borda e o número embaixo. */
export interface CellLook {
  /** O que vai na faixa de cima (barra de força), quando a folha tem faixa. */
  top?: ReactNode;
  tone?: 'loose' | 'bad';
  /** Borda grossa: vermelha (errou) ou laranja (a nota que mais escapa). */
  edge?: 'bad' | 'mark';
  below?: ReactNode;
  belowTone?: 'bad' | 'mark';
}

/** Uma barra da faixa de cima, de 0 a 1 da altura, na cor do acento, da fraca ou do erro. */
export function ForceBar({ value, tone }: { value: number; tone: 'accent' | 'soft' | 'bad' }) {
  return (
    <span
      className={cx(styles.bar, styles[tone])}
      style={{ height: `${String(Math.max(0.06, Math.min(1, value)) * 100)}%` }}
    />
  );
}

/** O traço do quanto a força variou, de `from` a `to` (0 a 1). */
export function SpreadLine({ from, to }: { from: number; to: number }) {
  const a = Math.max(0, Math.min(1, from));
  const b = Math.max(a + 0.06, Math.min(1, to));
  return (
    <span
      className={styles.spread}
      style={{ bottom: `${String(a * 100)}%`, height: `${String((b - a) * 100)}%` }}
    />
  );
}

/**
 * A folha das análises (#296), a mesma da tela de praticar: tempos numerados, pausa tracejada,
 * acento em caixa cheia e enfeite pequeno no canto, numa página de até 2 linhas. Por cima de cada
 * casa, a faixa da força (quando há); embaixo, o número da análise.
 */
export function AnalysisSheet({
  items,
  grid,
  rowBeats,
  cell,
  firstBeat,
  look,
  bars = false,
  strong,
  below = true,
  label,
}: {
  items: SheetItem[];
  grid: number;
  rowBeats: number;
  cell: number;
  /** O tempo da primeira casa (0 a 3), para numerar os tempos. */
  firstBeat: number;
  look: (item: Extract<SheetItem, { rest: false }>) => CellLook;
  /** Com a faixa de cima (força). */
  bars?: boolean;
  /** A linha tracejada do forte, de 0 a 1 da faixa; acima de 1, no alto dela. Nulo não desenha. */
  strong?: number | null;
  below?: boolean;
  label: string;
}) {
  const per = rowBeats * grid;
  const rows: SheetItem[][] = [];
  for (let i = 0; i < items.length; i += per) rows.push(items.slice(i, i + per));
  return (
    <div
      className={cx(styles.sheet, bars && styles.withBars)}
      style={{ '--cell': `${String(cell)}px` } as CSSProperties}
      role="img"
      aria-label={label}
    >
      {rows.map((row, ri) => {
        const groups: SheetItem[][] = [];
        row.forEach((it, k) => {
          const b = Math.floor((ri * per + k) / grid);
          (groups[b] ??= []).push(it);
        });
        return (
          <div key={ri} className={styles.row} aria-hidden="true">
            {bars && strong != null && (
              <span
                className={styles.strong}
                style={{ '--strong': String(Math.min(1, strong)) } as CSSProperties}
              />
            )}
            {groups.map((g, b) =>
              g.length ? (
                <span key={b} className={styles.beat}>
                  <span className={styles.beatNum}>{((firstBeat + b) % 4) + 1}</span>
                  <span className={styles.cells}>
                    {g.map((it) => (
                      <Cell key={it.key} item={it} look={look} bars={bars} below={below} />
                    ))}
                  </span>
                </span>
              ) : null,
            )}
          </div>
        );
      })}
    </div>
  );
}

function Cell({
  item,
  look,
  bars,
  below,
}: {
  item: SheetItem;
  look: (item: Extract<SheetItem, { rest: false }>) => CellLook;
  bars: boolean;
  below: boolean;
}) {
  if (item.rest) {
    return (
      <span className={styles.col}>
        {bars && <span className={styles.top} />}
        <span className={cx(styles.cell, styles.rest)}>
          <span className={styles.dash} />
        </span>
        {below && <span className={styles.below} />}
      </span>
    );
  }
  const l = look(item);
  return (
    <span className={styles.col}>
      {bars && <span className={styles.top}>{l.top}</span>}
      <span
        className={cx(
          styles.cell,
          item.accent && styles.accent,
          l.tone === 'loose' && styles.loose,
          l.tone === 'bad' && styles.badBg,
          l.edge === 'bad' && styles.edgeBad,
          l.edge === 'mark' && styles.edgeMark,
        )}
      >
        {item.grace && <span className={styles.grace}>{item.grace}</span>}
        {item.hand}
      </span>
      {below && (
        <span
          className={cx(
            styles.below,
            l.belowTone === 'bad' && styles.belowBad,
            l.belowTone === 'mark' && styles.belowMark,
          )}
        >
          {l.below}
        </span>
      )}
    </span>
  );
}
