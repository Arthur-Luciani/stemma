import { micPort, type MicState, type MicPort } from '../../practice/ports/mic';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { micStatusText } from './micText';
// A seção do microfone tem a mesma forma da seção da bateria.
import styles from './MidiSettings.module.css';
import { shortDate } from './progress';
import { usePracticeSettings } from './settings';
import { useMicCalibration } from './useMic';

const m = strings.practice.mic;

/**
 * O microfone nos Ajustes (#298): o estado (a permissão) e a calibração, guardada neste aparelho.
 */
export function MicSettings({
  portState,
  port = micPort,
}: {
  portState: MicState;
  port?: MicPort;
}) {
  const saved = usePracticeSettings().mic;
  const { state, start, cancel } = useMicCalibration(port);
  const ready = portState.kind === 'ready';
  // Depois de um erro ao gravar, calibrar de novo tenta ligar o microfone outra vez.
  const canCalibrate = ready || portState.kind === 'error';
  const running = state.status === 'running';

  let progress: string | null = null;
  if (state.status === 'running') {
    const p = state.progress;
    progress = !p
      ? m.starting
      : p.phase === 'tap'
        ? m.tapping(p.n, p.total)
        : m.listening(p.n, p.total);
  }

  let failure: string | null = null;
  if (state.status === 'failed') {
    failure =
      state.reason === 'click'
        ? m.failedClick(state.found, state.total)
        : state.reason === 'hits'
          ? m.failedTaps(state.found, state.total)
          : m.failed;
  }

  return (
    <section className={styles.section} aria-labelledby="practice-microphone">
      <span className={styles.label} id="practice-microphone">
        {m.section}
      </span>
      <p
        className={cx(styles.status, !ready && portState.kind !== 'requesting' && styles.alert)}
        role="status"
      >
        {micStatusText(portState)}
      </p>

      <div className={styles.latency}>
        <span className={styles.latencyHead}>
          <span className={styles.latencyTitle}>{m.calibrationTitle}</span>
          <span className={styles.latencyValue}>
            {saved
              ? `${m.calibrationValue(saved.latency)} · ${m.calibrationDate(shortDate(saved.at))}`
              : m.calibrationNone}
          </span>
        </span>
        {running ? (
          <>
            <p className={styles.progress} aria-live="polite">
              {progress}
            </p>
            <button type="button" className={styles.key} onClick={cancel}>
              {m.cancel}
            </button>
          </>
        ) : (
          <>
            <p className={styles.hint}>{canCalibrate ? m.calibrationHint : m.calibrateNeedsMic}</p>
            {failure && (
              <p className={cx(styles.hint, styles.alert)} role="alert">
                {failure}
              </p>
            )}
            <button type="button" className={styles.key} disabled={!canCalibrate} onClick={start}>
              {saved ? m.calibrateAgain : m.calibrate}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
