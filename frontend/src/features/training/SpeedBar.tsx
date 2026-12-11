import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';

import {
  MAX_SPEED_PCT,
  MIN_SPEED_PCT,
  ORIGINAL_SPEED_PCT,
  bpmBounds,
  bpmToPct,
  clampPct,
  isFast,
  isOriginal,
  pctToBpm,
  roundPct,
  stepSpeed,
} from '../../audio/speed';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { DoubleTapDetector } from './doubleTap';
import styles from './SpeedBar.module.css';

const t = strings.training;
/** Meia largura do polegar (px): o centro dele anda de uma ponta do trilho à outra. */
const THUMB_HALF = 12;
const PAGE_PCT = 10;
/** Marcas a cada 10%: 50, 60 … 150 (a do meio é o original). */
const TICKS = Array.from({ length: 11 }, (_, i) => MIN_SPEED_PCT + i * 10);

interface SpeedBarProps {
  /** Velocidade em % do original. */
  pct: number;
  /** BPM original da música; `null` = sem BPM medido (a velocidade fica em %). */
  bpm: number | null;
  onChange: (pct: number) => void;
  /** `true` no celular (toque); `false` no PC (clique e tecla 0). */
  touch: boolean;
}

/**
 * A barra de velocidade do Treino (#212): o BPM alvo em destaque, "110% · original 120", o
 * slider de 50% a 150% com a marca do original e os rótulos. Dois toques na barra (duplo clique
 * no PC) voltam ao original; não há botão de reset.
 */
export function SpeedBar({ pct, bpm, onChange, touch }: SpeedBarProps) {
  const shown = roundPct(pct);
  const target = bpm === null ? shown : pctToBpm(pct, bpm);
  const bounds = bpm === null ? null : bpmBounds(bpm);
  const atOriginal = isOriginal(pct);
  const doubleTap = useRef(new DoubleTapDetector());
  const ratio = (clampPct(pct) - MIN_SPEED_PCT) / (MAX_SPEED_PCT - MIN_SPEED_PCT);

  /** A velocidade sob o dedo; com BPM, cai no BPM inteiro mais perto (o número grande fecha). */
  const speedAt = (event: PointerEvent<HTMLDivElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    const travel = rect.width - 2 * THUMB_HALF;
    const at = travel > 0 ? (event.clientX - rect.left - THUMB_HALF) / travel : 0.5;
    const raw = clampPct(MIN_SPEED_PCT + Math.min(Math.max(at, 0), 1) * 100);
    return bpm === null ? Math.round(raw) : bpmToPct(pctToBpm(raw, bpm), bpm);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.focus();
    const double = doubleTap.current.tap({
      time: event.timeStamp,
      x: event.clientX,
      y: event.clientY,
    });
    if (double) {
      // O segundo toque só volta ao original: não segue o dedo.
      onChange(ORIGINAL_SPEED_PCT);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    onChange(speedAt(event));
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    onChange(speedAt(event));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = stepSpeed(pct, 1, bpm);
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = stepSpeed(pct, -1, bpm);
        break;
      case 'PageUp':
        next = clampPct(shown + PAGE_PCT);
        break;
      case 'PageDown':
        next = clampPct(shown - PAGE_PCT);
        break;
      case 'Home':
        next = MIN_SPEED_PCT;
        break;
      case 'End':
        next = MAX_SPEED_PCT;
        break;
    }
    if (next === null) return;
    event.preventDefault();
    // As setas do slider não podem virar ±5 s do mixer.
    event.stopPropagation();
    onChange(next);
  };

  return (
    <section className={styles.speed} aria-label={bpm === null ? t.speedTitlePct : t.speedTitleBpm}>
      <h3 className={styles.title}>{bpm === null ? t.speedTitlePct : t.speedTitleBpm}</h3>
      <div className={styles.big}>
        <button
          type="button"
          className={styles.step}
          aria-label={bpm === null ? t.lessPct : t.lessBpm}
          onClick={() => {
            onChange(stepSpeed(pct, -1, bpm));
          }}
        >
          <span aria-hidden="true">−</span>
        </button>
        <span className={styles.number} aria-live="polite">
          <span className={styles.value}>{target}</span>
          <span className={styles.unit}>{bpm === null ? t.unitPct : t.unitBpm}</span>
        </span>
        <button
          type="button"
          className={styles.step}
          aria-label={bpm === null ? t.morePct : t.moreBpm}
          onClick={() => {
            onChange(stepSpeed(pct, 1, bpm));
          }}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
      <p className={styles.support}>{t.support(shown, bounds?.original ?? null)}</p>
      <div
        role="slider"
        tabIndex={0}
        aria-label={t.speedAria(shown, bpm === null ? null : target)}
        aria-orientation="horizontal"
        aria-valuemin={MIN_SPEED_PCT}
        aria-valuemax={MAX_SPEED_PCT}
        aria-valuenow={shown}
        aria-valuetext={t.speedValueText(shown, bpm === null ? null : target)}
        className={styles.bar}
        style={{ '--ratio': ratio } as CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
      >
        <span className={styles.track} />
        <span className={styles.fill} />
        {TICKS.map((tick) => (
          <span
            key={tick}
            className={cx(styles.tick, tick === ORIGINAL_SPEED_PCT && styles.original)}
            style={{ '--tick': (tick - MIN_SPEED_PCT) / 100 } as CSSProperties}
          />
        ))}
        <span className={styles.thumb} />
      </div>
      <div className={styles.bounds} aria-hidden="true">
        <span className={styles.boundMin}>{t.boundMin(bounds?.min ?? null)}</span>
        <span className={styles.boundOriginal}>{t.boundOriginal(bounds?.original ?? null)}</span>
        <span className={styles.boundMax}>{t.boundMax(bounds?.max ?? null)}</span>
      </div>
      {!touch && <p className={styles.hint}>{bpm === null ? t.stepPcPct : t.stepPcBpm}</p>}
      {!atOriginal && <p className={styles.hint}>{touch ? t.hintTouch : t.hintPc}</p>}
      {isFast(pct) && (
        <p role="status" className={styles.warn}>
          <span className={styles.warnMark} aria-hidden="true" />
          {t.warnFast}
        </p>
      )}
    </section>
  );
}
