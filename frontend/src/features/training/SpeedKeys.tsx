import { useCallback, useRef } from 'react';

import type { AudioEngine } from '../../audio/AudioEngine';
import {
  isFast,
  onSpeedKey,
  ORIGINAL_SPEED_PCT,
  pctToBpm,
  roundPct,
  SPEED_KEYS,
  speedKeyActive,
  speedSide,
  stepSpeedHeld,
  type HeldStep,
} from '../../audio/speed';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { useHoldRepeat, type HoldOptions } from '../mixer/holdRepeat';
import { Key } from './Key';
import styles from './SpeedKeys.module.css';
import { setUserSpeed } from './training';

const t = strings.training;

/** O − e o + da velocidade: 1 BPM (ou 5%) no toque; segurando, 1 BPM a cada 70 ms e, depois de 1,5 s, 5 BPM. */
const SPEED_HOLD: HoldOptions = {
  first: 1,
  step: (heldMs) => (heldMs > 1500 ? 5 : 1),
  delayMs: 400,
  tickMs: (heldMs) => (heldMs > 1500 ? 120 : 70),
};

interface SpeedKeysProps {
  engine: AudioEngine | null;
  /** A velocidade de agora, em % do original. */
  pct: number;
  /** O BPM medido; `null` = tudo em %. */
  bpm: number | null;
  /** PC: dicas e rótulos falam das teclas ([ ], 0). */
  desktop: boolean;
}

/**
 * A velocidade do Treino em teclas (#249): 60 · 70 · 80 · 90 · 100%, o − e o + de 1 BPM (5% sem
 * BPM) com o número grande, e a dica. Segurar o − ou o + acelera e **para no 100%**; soltar e
 * tocar de novo passa dele. Toda mudança passa por `setUserSpeed`: leva a rampa junto.
 */
export function SpeedKeys({ engine, pct, bpm, desktop }: SpeedKeysProps) {
  // O lado do original em que a velocidade estava quando o toque começou.
  const side = useRef<-1 | 0 | 1>(0);
  const inBpm = bpm !== null;

  const onStep = useCallback(
    (delta: number, held: boolean): boolean => {
      if (!engine) return false;
      const current = engine.speed * 100;
      if (!held) side.current = speedSide(current);
      const next: HeldStep = stepSpeedHeld(
        current,
        delta > 0 ? 1 : -1,
        bpm,
        // O primeiro passo (o toque) pode atravessar o original; só a repetição para nele.
        held ? side.current : 0,
        Math.abs(delta) > 1,
      );
      setUserSpeed(engine, next.pct);
      return !next.done;
    },
    [engine, bpm],
  );
  const { handlers } = useHoldRepeat(onStep, SPEED_HOLD);

  const shown = inBpm ? pctToBpm(pct, bpm) : roundPct(pct);
  const lessLabel = desktop ? t.lessPc(inBpm) : inBpm ? t.lessBpm : t.lessPct;
  const moreLabel = desktop ? t.morePc(inBpm) : inBpm ? t.moreBpm : t.morePct;
  const fast = isFast(pct);

  return (
    <Frame className={cx(styles.speed, desktop && styles.pc)}>
      <div className={styles.head}>
        <h3 className={styles.title}>{t.speedTitle}</h3>
        {!onSpeedKey(pct, bpm) && (
          <span className={styles.corner}>{t.ofOriginal(roundPct(pct))}</span>
        )}
      </div>
      <div className={styles.keys} role="group" aria-label={t.speedGroup}>
        {SPEED_KEYS.map((key) => {
          const original = key === ORIGINAL_SPEED_PCT;
          const keyBpm = inBpm ? pctToBpm(key, bpm) : null;
          return (
            <Key
              key={key}
              className={cx(styles.key, desktop && styles.keyPc)}
              active={speedKeyActive(key, pct, bpm)}
              disabled={engine === null}
              aria-label={t.keyAria(key, keyBpm, original, desktop)}
              onClick={() => {
                setUserSpeed(engine, key);
              }}
            >
              {original && desktop && (
                <kbd className={styles.chip} aria-hidden="true">
                  0
                </kbd>
              )}
              <span className={styles.big}>{t.keyPct(key)}</span>
              {(original || keyBpm !== null) && (
                <span className={styles.sub}>
                  {original ? t.keyOriginal : `${String(keyBpm)} ${t.unitBpm}`}
                </span>
              )}
            </Key>
          );
        })}
      </div>
      <div className={styles.fine}>
        <button
          type="button"
          className={styles.step}
          aria-label={lessLabel}
          disabled={engine === null}
          {...handlers(-1)}
        >
          −
        </button>
        <span className={styles.value} aria-live="off">
          <span className={styles.number}>{shown}</span>
          <span className={styles.unit}>{inBpm ? t.unitBpm : t.unitPct}</span>
        </span>
        <button
          type="button"
          className={styles.step}
          aria-label={moreLabel}
          disabled={engine === null}
          {...handlers(1)}
        >
          +
        </button>
      </div>
      <p className={cx(styles.hint, fast && styles.warn)} role={fast ? 'status' : undefined}>
        {fast ? t.warnFast : desktop ? t.holdHintPc : t.holdHint}
      </p>
    </Frame>
  );
}
