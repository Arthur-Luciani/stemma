import { useEffect } from 'react';

import type { AudioEngine } from '../../audio/AudioEngine';
import { makeRamp, pctToRampUnits, rampLaps, rampTarget, RAMP_STEPS } from '../../audio/ramp';
import { isOriginal, referenceBpm } from '../../audio/speed';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Key } from './Key';
import styles from './RampSection.module.css';
import { useLoopOn, useRamp } from './useTraining';

const t = strings.training;

interface RampSectionProps {
  engine: AudioEngine | null;
  /** A velocidade de agora, em % do original. */
  pct: number;
  bpm: number | null;
  desktop: boolean;
}

/**
 * "Subir aos poucos" (#213, #249): sai da velocidade escolhida e sobe até o original (100%), um
 * passo a cada volta do trecho em loop; nunca passa dele. Em teclas: Não · +2 · +5 · +10 (BPM por
 * volta, ou % sem BPM). Só vale com um loop ligado e uma velocidade abaixo do original.
 */
export function RampSection({ engine, pct, bpm, desktop }: RampSectionProps) {
  const loopOn = useLoopOn(engine);
  const active = useRamp(engine);
  const unit = bpm === null ? null : referenceBpm(bpm);
  const inBpm = unit !== null;
  // Corrigir o BPM com a rampa rodando muda a régua dela: desliga (a velocidade fica).
  useEffect(() => {
    if (active && active.bpm !== unit) engine?.setRamp(null);
  }, [active, unit, engine]);

  const atOriginal = isOriginal(pct);
  const disabled = !engine || !loopOn || atOriginal;
  const text = !loopOn
    ? desktop
      ? t.rampNeedsLoopPc
      : t.rampNeedsLoop
    : atOriginal
      ? t.rampNeedsSpeed
      : active
        ? t.rampOn(active.start, active.end, active.step, rampLaps(active), inBpm)
        : t.rampIdle(pctToRampUnits(pct, unit), rampTarget(unit), inBpm);

  const choose = (step: number | null) => {
    if (!engine) return;
    engine.setRamp(step === null ? null : makeRamp(engine.speed * 100, step, bpm));
  };

  return (
    <div className={cx(styles.section, desktop && styles.pc)}>
      <div className={styles.head}>
        <h3 className={styles.title}>{t.ramp}</h3>
        <span className={styles.unit}>{t.rampUnit(inBpm)}</span>
      </div>
      <div className={styles.keys} role="group" aria-label={t.rampGroup(inBpm)}>
        <Key
          className={styles.key}
          active={!active}
          disabled={disabled}
          onClick={() => {
            choose(null);
          }}
        >
          {t.rampNone}
        </Key>
        {RAMP_STEPS.map((step) => (
          <Key
            key={step}
            className={styles.key}
            active={active?.step === step}
            disabled={disabled}
            aria-label={t.rampStepAria(step, inBpm)}
            onClick={() => {
              choose(step);
            }}
          >
            {t.rampStepKey(step)}
          </Key>
        ))}
      </div>
      <p className={styles.text}>{text}</p>
    </div>
  );
}
