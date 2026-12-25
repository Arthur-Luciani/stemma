import type { CalibrationTarget } from '../../practice/calibrationPaths';
import type { CalibrationResult, CalibrationStep } from '../../practice/CalibrationRunner';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './InputSettings.module.css';
import { shortDate } from './progress';
import type { SavedCalibration } from './settings';
import { useCalibration } from './useCalibration';

const c = strings.practice.calibration;

/** O que fazer agora, numa frase. */
function stepText(step: CalibrationStep): string {
  switch (step.kind) {
    case 'preparing':
      return c.preparing;
    case 'silence':
      return c.silence(step.n, step.total);
    case 'round':
      if (step.beat === 0) return c.getReady;
      if (step.tap < 0) return c.listen;
      return step.tapOn === 'click' ? c.tapOnClick : c.tapInGap;
    case 'measuring':
      return c.measuring;
  }
}

/** Batendo junto com o clique, só os números, um por clique; no espaço, o que cada tempo é. */
const BEATS = {
  click: [null, null, null, null],
  gap: [c.clickBeat, c.tapBeat],
} as const;

/** A rodada: o tempo da vez, e um quadrado para cada batida, cheio quando ela chega. */
function RoundStrip({ step }: { step: Extract<CalibrationStep, { kind: 'round' }> }) {
  const { tapOn, tap, beat, heard } = step;
  return (
    <>
      <div className={styles.beats} aria-hidden="true">
        {BEATS[tapOn].map((label, i) => (
          <span key={i} className={cx(styles.beat, beat === i + 1 && styles.now)}>
            <span className={styles.num}>{i + 1}</span>
            {label}
          </span>
        ))}
      </div>
      <div
        className={styles.taps}
        role="img"
        aria-label={c.heard(heard.filter(Boolean).length, heard.length)}
      >
        {heard.map((ok, i) => (
          <span
            key={i}
            className={cx(
              styles.tap,
              ok ? styles.ok : i < tap && styles.missed,
              i === tap && styles.current,
            )}
          />
        ))}
      </div>
    </>
  );
}

/**
 * A calibração de uma entrada, nos Ajustes (#334): o que está guardado, Calibrar e a rodada. É a
 * mesma na bateria e no microfone; o que muda é o que ela toca, onde a pessoa bate (#349) e o texto.
 * A rodada que o PC recusa não troca a que está guardada.
 */
export function CalibrationPanel({
  saved,
  none,
  hint,
  target,
  onDone,
}: {
  saved?: SavedCalibration;
  /** O que dizer sem calibração guardada. */
  none: string;
  /** Como se faz, ou o que falta para poder calibrar. */
  hint: string;
  /** O que calibrar; `null` enquanto a entrada não está pronta. */
  target: CalibrationTarget | null;
  onDone: (result: CalibrationResult) => void;
}) {
  const { state, start, cancel } = useCalibration(onDone);
  return (
    <div className={styles.panel}>
      <span className={styles.head}>
        <span className={styles.title}>{c.title}</span>
        <span className={styles.value}>
          {saved ? c.value(saved.delay, saved.spread, shortDate(saved.at)) : none}
        </span>
      </span>
      {state.status === 'running' ? (
        <>
          <p className={styles.step} role="status">
            {stepText(state.step)}
          </p>
          {state.step.kind === 'round' && <RoundStrip step={state.step} />}
          <button type="button" className={styles.key} onClick={cancel}>
            {c.cancel}
          </button>
        </>
      ) : (
        <>
          <p className={styles.hint}>{hint}</p>
          {state.status === 'failed' && (
            <p className={cx(styles.hint, styles.alert)} role="alert">
              {state.message}
              {saved && ` ${c.kept}`}
            </p>
          )}
          <button
            type="button"
            className={styles.key}
            disabled={!target}
            onClick={() => {
              if (target) start(target);
            }}
          >
            {saved ? c.calibrateAgain : c.calibrate}
          </button>
        </>
      )}
    </div>
  );
}
