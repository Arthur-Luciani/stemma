import type { ReactNode } from 'react';

import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { clampBpm, tempoKeys } from './rudiment';
import {
  barsFor,
  clock,
  durationSeconds,
  DURATION_PRESETS,
  stepDuration,
  switchMode,
  type Duration,
} from './settings';
import styles from './TempoControl.module.css';

const t = strings.practice.rudiment;

export type VisorFocus = 'tempo' | 'duration';

/** O emblema de traço de cada valor no visor: o metrônomo (andamento) e a ampulheta (duração). */
function ParamGlyph({ focus }: { focus: VisorFocus }) {
  return (
    <svg
      className={styles.glyph}
      width="14"
      height="14"
      viewBox="0 0 28 28"
      aria-hidden="true"
      focusable="false"
    >
      {focus === 'tempo' ? (
        <>
          <path d="M14 3L25 25H3Z" />
          <line x1="14" y1="23" x2="18" y2="9" />
        </>
      ) : (
        <path d="M4 3H24L14 14L24 25H4L14 14Z" />
      )}
    </svg>
  );
}

interface TempoControlProps {
  focus: VisorFocus;
  onFocus: (focus: VisorFocus) => void;
  bpm: number;
  onBpm: (bpm: number) => void;
  cleanBpm: number | null;
  /** A duração desta tentativa (a padrão ou a "só nesta"). */
  duration: Duration;
  onDuration: (d: Duration) => void;
  /** A duração padrão, para marcar o atalho que é o padrão. */
  defaultDuration: Duration;
  /**
   * Tocando (#293): o − e o + somem (o lugar fica), o visor fica no andamento e a fileira dos
   * atalhos dá lugar a esta (a contagem, depois o compasso e o tempo).
   */
  live?: ReactNode;
}

/**
 * O andamento e a duração num visor só (protótipo, opção D): − visor +, e embaixo os atalhos do
 * que está em destaque. O valor em destaque fica grande; o outro, numa etiqueta no canto. Tocar
 * no visor troca o destaque; a tela abre no andamento. Calmo de propósito: papel e tinta.
 */
export function TempoControl({
  focus,
  onFocus,
  bpm,
  onBpm,
  cleanBpm,
  duration,
  onDuration,
  defaultDuration,
  live,
}: TempoControlProps) {
  const isLive = live !== undefined;
  const isTempo = isLive || focus === 'tempo';
  const minutes = duration.mode === 'minutes';
  const bars = barsFor(duration, bpm);
  const durBig = minutes ? clock(duration.minutes * 60) : String(bars);
  const durUnit = minutes ? t.minutes : t.bars;

  const rel =
    cleanBpm === null
      ? t.relNone
      : bpm === cleanBpm
        ? t.relSame
        : bpm > cleanBpm
          ? t.relAbove(bpm - cleanBpm)
          : t.relBelow(cleanBpm - bpm);
  const relGood = cleanBpm !== null && bpm <= cleanBpm;

  const current = isTempo ? t.tempo : t.duration;
  const next = isTempo ? t.duration : t.tempo;
  const step = (dir: -1 | 1) => {
    if (isTempo) onBpm(clampBpm(bpm + dir));
    else onDuration(stepDuration(duration, dir));
  };
  const stepLabel = (dir: -1 | 1) =>
    isTempo
      ? dir < 0
        ? t.bpmDown
        : t.bpmUp
      : minutes
        ? dir < 0
          ? t.minutesDown
          : t.minutesUp
        : dir < 0
          ? t.barsDown
          : t.barsUp;

  return (
    <div className={styles.control}>
      <div className={styles.row}>
        <button
          type="button"
          className={cx(styles.step, isLive && styles.hidden)}
          aria-label={stepLabel(-1)}
          aria-hidden={isLive || undefined}
          tabIndex={isLive ? -1 : undefined}
          onClick={() => {
            step(-1);
          }}
        >
          −
        </button>
        <div className={styles.visor}>
          <button
            type="button"
            className={styles.visorButton}
            aria-label={t.visorLabel(current, next)}
            disabled={isLive}
            onClick={() => {
              onFocus(isTempo ? 'duration' : 'tempo');
            }}
          />
          <span className={styles.visorTop}>
            <span className={styles.visorName}>{current}</span>
            <span className={styles.tag}>
              <ParamGlyph focus={isTempo ? 'duration' : 'tempo'} />
              <span className={styles.tagValue}>{isTempo ? durBig : String(bpm)}</span>
              <span className={styles.tagUnit}>{isTempo ? durUnit : t.bpm}</span>
            </span>
          </span>
          <span className={styles.visorMain} aria-live="polite">
            <span className={styles.big}>
              <span className={styles.bigNum}>{isTempo ? bpm : durBig}</span>
              <span className={styles.bigUnit}>{isTempo ? t.bpm : durUnit}</span>
            </span>
            <span className={cx(styles.sub, isTempo && relGood && styles.good)}>
              {isTempo
                ? rel
                : t.atBpm(minutes ? t.barsCount(bars) : clock(durationSeconds(bars, bpm)), bpm)}
            </span>
          </span>
        </div>
        <button
          type="button"
          className={cx(styles.step, isLive && styles.hidden)}
          aria-label={stepLabel(1)}
          aria-hidden={isLive || undefined}
          tabIndex={isLive ? -1 : undefined}
          onClick={() => {
            step(1);
          }}
        >
          +
        </button>
      </div>
      {isLive ? (
        live
      ) : isTempo ? (
        <div className={styles.keys}>
          {tempoKeys(cleanBpm).map((k) => (
            <button
              key={k.label}
              type="button"
              className={styles.key}
              aria-pressed={bpm === k.bpm}
              onClick={() => {
                onBpm(k.bpm);
              }}
            >
              <span className={styles.keyLabel}>{t.keys[k.label]}</span>
              <span className={styles.keyValue}>{k.bpm}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className={cx(styles.keys, styles.durationKeys)}>
          {DURATION_PRESETS[duration.mode].map((v) => {
            const on = minutes ? duration.minutes === v : duration.bars === v;
            const isDefault =
              defaultDuration.mode === duration.mode &&
              (minutes ? defaultDuration.minutes === v : defaultDuration.bars === v);
            return (
              <button
                key={v}
                type="button"
                className={styles.key}
                aria-pressed={on}
                onClick={() => {
                  onDuration(minutes ? { ...duration, minutes: v } : { ...duration, bars: v });
                }}
              >
                <span className={styles.keyLabel}>{isDefault ? t.presetDefault : ''}</span>
                <span className={styles.keyValue}>
                  {minutes ? clock(v * 60) : v}
                  {!minutes && <span className={styles.keyUnit}>{t.bars}</span>}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            className={cx(styles.key, styles.switch)}
            aria-label={t.switchLabel(minutes ? 'bars' : 'minutes')}
            onClick={() => {
              onDuration(switchMode(duration, minutes ? 'bars' : 'minutes', bpm));
            }}
          >
            <span aria-hidden="true" className={styles.switchArrow}>
              ⇄
            </span>
            <span className={styles.switchTo}>{t.switchTo[minutes ? 'bars' : 'minutes']}</span>
          </button>
        </div>
      )}
    </div>
  );
}
