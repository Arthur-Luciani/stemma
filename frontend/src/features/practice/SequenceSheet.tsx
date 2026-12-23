import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';

import type { Rudiment } from '../../api/types';
import type { AttemptRunner } from '../../practice/AttemptRunner';
import type { AttemptPosition } from '../../practice/schedule';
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
import { useAttemptView } from './useAttempt';

/** Altura de uma linha (número do tempo + nota de 48) e o vão entre linhas. */
export const SEQUENCE_ROW = 66;
export const SEQUENCE_GAP = 6;
/** Passo de uma linha: múltiplo dos 6 px da retícula, que sobe junto sem pular. */
const STEP = SEQUENCE_ROW + SEQUENCE_GAP;

type Line = { beat: number; slots: Slot[] }[];

function Cell({ slot }: { slot: Slot }) {
  if (slot.rest) {
    return (
      <span data-k={slot.k} className={cx(styles.cell, styles.rest)}>
        <span className={styles.dash} />
      </span>
    );
  }
  return (
    <span data-k={slot.k} className={cx(styles.cell, slot.accent && styles.accent)}>
      {slot.grace && <span className={styles.grace}>{slot.grace}</span>}
      {slot.hand}
      {slot.buzz && <span className={styles.buzz}>z</span>}
    </span>
  );
}

/**
 * Acende a folha pela vista da tentativa, direto no DOM (muda a cada casa da grade; o React não
 * renderiza nesse ritmo): a nota da vez em laranja, as já tocadas da linha de cima apagadas e o
 * número do tempo da vez sublinhado. Na contagem, a primeira nota acende para mostrar onde começa.
 */
function paint(root: HTMLElement, view: AttemptPosition, per: number, grid: number) {
  const counting = view.slot < 0;
  const now = counting ? 0 : view.slot;
  const rowStart = Math.floor(now / per) * per;
  root.querySelectorAll<HTMLElement>('[data-k]').forEach((el) => {
    const k = Number(el.dataset.k);
    el.dataset.state = k === now ? 'now' : !counting && k >= rowStart && k < now ? 'past' : '';
  });
  const beat = counting ? -1 : Math.floor(now / grid);
  root.querySelectorAll<HTMLElement>('[data-b]').forEach((el) => {
    el.dataset.state = Number(el.dataset.b) === beat ? 'now' : '';
  });
}

function clearPaint(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[data-state]').forEach((el) => {
    el.dataset.state = '';
  });
}

/**
 * A sequência em letras grandes (#292, protótipo): R e L agrupados por tempo, com o número do tempo
 * em cima; acento em caixa cheia, enfeite pequeno no canto, pausa tracejada. O rudimento se repete
 * até encher os compassos da tentativa, e a folha mostra as primeiras `rows` linhas.
 *
 * Tocando (#293, `runner`), a linha da vez fica no alto: quando ela termina, as linhas e a retícula
 * sobem uma, como no protótipo. A folha tem exatamente os compassos da tentativa; no último, as
 * linhas acabam e sobra papel, sem voltar ao começo.
 */
export function SequenceSheet({
  rudiment,
  bars,
  rows,
  runner,
}: {
  rudiment: Rudiment;
  bars: number;
  rows: number;
  /** A tentativa, enquanto toca. */
  runner?: AttemptRunner;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, SHEET_WIDTH);
  const { beats, cell } = rowLayout(rudiment.grid, width);
  const per = beats * rudiment.grid;
  const lines = useMemo(() => {
    const track = buildTrack(rudiment, bars);
    const out: Line[] = [];
    for (let i = 0; i < track.length; i += per) {
      const groups: Line = [];
      for (const s of track.slice(i, i + per)) {
        const g = groups.at(-1);
        if (g?.beat === s.beat) g.slots.push(s);
        else groups.push({ beat: s.beat, slots: [s] });
      }
      out.push(groups);
    }
    return out;
  }, [rudiment, bars, per]);

  const live = runner !== undefined;
  const row = useAttemptView(runner, (v) => (v.slot < 0 ? 0 : Math.floor(v.slot / per)), 0);
  const height = rows * SEQUENCE_ROW + (rows - 1) * SEQUENCE_GAP;
  // Parado, as primeiras `rows` linhas; tocando, também a de cima que sai e a de baixo que entra.
  const first = live ? Math.max(0, row - 1) : 0;
  const last = Math.min(lines.length, live ? row + rows + 1 : rows);

  useEffect(() => {
    const root = ref.current;
    if (!runner || !root) return;
    const off = runner.on('view', (v) => {
      paint(root, v, per, rudiment.grid);
    });
    return () => {
      off();
      clearPaint(root);
    };
  }, [runner, per, rudiment.grid]);

  // As linhas que entram depois de uma troca de linha nascem sem marca: acende de novo.
  useLayoutEffect(() => {
    const root = ref.current;
    if (runner && root) paint(root, runner.view, per, rudiment.grid);
  });

  return (
    <div
      className={styles.sheet}
      style={live ? { backgroundPositionY: `${String(-row * STEP)}px` } : undefined}
    >
      <div
        ref={ref}
        className={styles.viewport}
        style={{ height, '--cell': `${String(cell)}px` } as CSSProperties}
        role="img"
        aria-label={strings.practice.rudiment.sequenceLabel(stickingText(rudiment), bars)}
      >
        {lines.slice(first, last).map((groups, i) => {
          const li = first + i;
          return (
            <div
              key={li}
              className={styles.line}
              style={{ transform: `translateY(${String((li - row) * STEP)}px)` }}
              aria-hidden="true"
            >
              {groups.map((g) => (
                <span key={g.beat} className={styles.beat}>
                  <span data-b={g.beat} className={styles.beatNum}>
                    {(g.beat % BEATS_PER_BAR) + 1}
                  </span>
                  <span className={styles.cells}>
                    {g.slots.map((s) => (
                      <Cell key={s.k} slot={s} />
                    ))}
                  </span>
                </span>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
