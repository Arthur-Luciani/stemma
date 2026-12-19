import type { ReactNode } from 'react';

import type { PracticeAttemptItem } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './HistoryChart.module.css';
import { shortDate } from './progress';
import { signed } from './result';
import { accentPct, stepPath } from './training';

const c = strings.practice.history.chart;

export type ChartMode = 'bpm' | 'firm' | 'hands' | 'acc';

const W = 354;
const H = 168;
const PL = 30;
const PR = 8;
const PT = 10;
const PB = 22;

/** A faixa verde da firmeza: até ±10 ms (o "firme" da aba Tempo). */
const FIRM_MS = 10;

interface Scale {
  y: (v: number) => number;
  grid: ReactNode;
}

function scale(lo: number, hi: number, fmt: (v: number) => string): Scale {
  const y = (v: number) => PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo));
  const step = (hi - lo) / 4;
  const grid = Array.from({ length: 5 }, (_, k) => {
    const v = lo + step * k;
    return (
      <g key={k}>
        <path d={`M${String(PL)} ${y(v).toFixed(1)}H${String(W - PR)}`} className={styles.grid} />
        <text x={PL - 5} y={(y(v) + 4).toFixed(1)} textAnchor="end" className={styles.tick}>
          {fmt(v)}
        </text>
      </g>
    );
  });
  return { y, grid };
}

function Legend({ children }: { children: ReactNode }) {
  return (
    <div className={styles.legend} aria-hidden="true">
      {children}
    </div>
  );
}

/**
 * Os gráficos do histórico (protótipo): uma tentativa por ponto, da mais antiga à mais nova, com as
 * datas da primeira e da última embaixo. `items` vêm da mais antiga à mais nova.
 */
export function HistoryChart({
  items,
  mode,
}: {
  items: readonly PracticeAttemptItem[];
  mode: ChartMode;
}) {
  const n = items.length;
  const first = items[0];
  const last = items.at(-1);
  if (!first || !last) return null;
  const x = (i: number) => PL + (W - PL - PR) * (n === 1 ? 0.5 : i / (n - 1));
  const dates = (
    <>
      <text x={PL} y={H - 5} className={styles.tick}>
        {shortDate(first.created_at)}
      </text>
      <text x={W - PR} y={H - 5} textAnchor="end" className={styles.tick}>
        {shortDate(last.created_at)}
      </text>
    </>
  );
  const svg = (label: string, children: ReactNode) => (
    <svg
      viewBox={`0 0 ${String(W)} ${String(H)}`}
      className={styles.svg}
      role="img"
      aria-label={label}
    >
      {children}
      {dates}
    </svg>
  );

  if (mode === 'bpm') {
    const vals = items.map((it) => it.bpm);
    const lo = Math.floor((Math.min(...vals) - 4) / 8) * 8;
    const hi = Math.ceil((Math.max(...vals) + 4) / 8) * 8;
    const { y, grid } = scale(lo, hi, (v) => String(Math.round(v)));
    const d = stepPath(items, x, y);
    return (
      <>
        {svg(
          c.bpmLabel,
          <>
            {grid}
            {d && <path d={d} className={styles.step} />}
            {items.map((it, i) => (
              <rect
                key={it.id}
                x={(x(i) - 5).toFixed(1)}
                y={(y(it.bpm) - 5).toFixed(1)}
                width={10}
                height={10}
                className={cx(
                  styles.dot,
                  it.clean && (i === n - 1 ? styles.dotLast : styles.dotOn),
                )}
              />
            ))}
          </>,
        )}
        <Legend>
          <span>{c.clean}</span>
          <span>{c.notClean}</span>
          <span>{c.line}</span>
        </Legend>
      </>
    );
  }

  if (mode === 'firm') {
    const pts = items
      .map((it, i) => ({ i, v: it.firmness_ms }))
      .filter((p): p is { i: number; v: number } => p.v != null);
    const hi = Math.ceil((Math.max(FIRM_MS, ...pts.map((p) => p.v)) + 2) / 5) * 5;
    const { y, grid } = scale(0, hi, (v) => `±${String(Math.round(v))}`);
    const d = pts
      .map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)} ${y(p.v).toFixed(1)}`)
      .join('');
    return (
      <>
        {svg(
          c.firmLabel,
          <>
            <rect
              x={PL}
              y={y(FIRM_MS).toFixed(1)}
              width={W - PL - PR}
              height={(y(0) - y(FIRM_MS)).toFixed(1)}
              className={styles.band}
            />
            {grid}
            {d && <path d={d} className={styles.line} />}
            {pts.map((p) => (
              <rect
                key={p.i}
                x={(x(p.i) - 4).toFixed(1)}
                y={(y(p.v) - 4).toFixed(1)}
                width={8}
                height={8}
                className={styles.dotSolid}
              />
            ))}
          </>,
        )}
        <p className={styles.note}>{c.firmNote}</p>
      </>
    );
  }

  if (mode === 'hands') {
    const vals = items
      .flatMap((it) => [it.right_ms, it.left_ms])
      .filter((v): v is number => v != null);
    const lo = Math.floor(Math.min(-10, ...vals) / 5) * 5;
    const hi = Math.ceil(Math.max(10, ...vals) / 5) * 5;
    const { y, grid } = scale(lo, hi, (v) => signed(v));
    const line = (key: 'right_ms' | 'left_ms') =>
      items
        .map((it, i) => ({ i, v: it[key] }))
        .filter((p): p is { i: number; v: number } => p.v != null)
        .map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)} ${y(p.v).toFixed(1)}`)
        .join('');
    const right = line('right_ms');
    const left = line('left_ms');
    return (
      <>
        {svg(
          c.handsLabel,
          <>
            <path
              d={`M${String(PL)} ${y(0).toFixed(1)}H${String(W - PR)}`}
              className={styles.zero}
            />
            {grid}
            {right && <path d={right} className={styles.line} />}
            {left && <path d={left} className={cx(styles.line, styles.lineLeft)} />}
          </>,
        )}
        <Legend>
          <span className={styles.ink}>{c.right}</span>
          <span className={styles.offset}>{c.left}</span>
          <span>{c.below}</span>
        </Legend>
      </>
    );
  }

  const { y, grid } = scale(0, 100, (v) => `${String(Math.round(v))}%`);
  return (
    <>
      {svg(
        c.accLabel,
        <>
          <path
            d={`M${String(PL)} ${y(100).toFixed(1)}H${String(W - PR)}`}
            className={styles.zero}
          />
          {grid}
          {items.map((it, i) => {
            const pct = accentPct(it);
            if (pct === null) return null;
            const extra = (it.strong_misplaced ?? 0) > 0;
            const ok = it.accents_strong === it.accents && !extra;
            return (
              <g key={it.id}>
                <rect
                  x={(x(i) - 5).toFixed(1)}
                  y={(y(pct) - 5).toFixed(1)}
                  width={10}
                  height={10}
                  className={cx(styles.dot, ok && styles.dotOn)}
                />
                {extra && (
                  <path
                    d={`M${(x(i) - 4).toFixed(1)} ${(y(pct) - 11).toFixed(1)}h8`}
                    className={styles.extra}
                  />
                )}
              </g>
            );
          })}
        </>,
      )}
      <Legend>
        <span>{c.accAll}</span>
        <span>{c.accMissing}</span>
        <span className={styles.offset}>{c.accExtra}</span>
      </Legend>
    </>
  );
}
