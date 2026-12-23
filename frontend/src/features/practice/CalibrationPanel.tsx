import type { CalibrationTarget } from '../../practice/calibrationPaths';
import type { CalibrationResult, CalibrationStep } from '../../practice/CalibrationRunner';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './InputSettings.module.css';
import { shortDate } from './progress';
import type { SavedCalibration } from './settings';
import { useCalibration } from './useCalibration';

const c = strings.practice.calibration;

/** Acima disto (ms) o atraso variou demais: a tela sugere calibrar de novo. */
const HIGH_SPREAD = 25;

/** O que fazer agora, numa frase. */
function stepText(step: CalibrationStep): string {
  switch (step.kind) {
    case 'preparing':
      return c.preparing;
    case 'silence':
      return c.silence(step.n, step.total);
    case 'round':
      return step.gap < 0 ? c.getReady : c.tap;
    case 'measuring':
      return c.measuring;
  }
}

/** A rodada: o clique no 1, a batida no 2, e um quadrado para cada batida, cheio quando ela chega. */
function RoundStrip({ step }: { step: Extract<CalibrationStep, { kind: 'round' }> }) {
  const { gap, beat, heard } = step;
  return (
    <>
      <div className={styles.beats} aria-hidden="true">
        {([1, 2] as const).map((n) => (
          <span key={n} className={cx(styles.beat, beat === n && styles.now)}>
            <span className={styles.num}>{n}</span>
            {n === 1 ? c.clickBeat : c.tapBeat}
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
              ok ? styles.ok : i < gap && styles.missed,
              i === gap && styles.current,
            )}
          />
        ))}
      </div>
    </>
  );
}

/**
 * A calibração de uma entrada, nos Ajustes (#334): o que está guardado, Calibrar e a rodada. É a
 * mesma na bateria e no microfone; o que muda é o que ela toca e o texto.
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
            </p>
          )}
          {state.status === 'done' && saved && saved.spread > HIGH_SPREAD && (
            <p className={styles.hint} role="status">
              {c.high}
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
