import { HIGH_SPREAD } from '../../practice/ports/calibration';
import { midiConnection, type MidiConnection, type MidiState } from '../../practice/MidiConnection';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { midiNeedsAction, midiStatusText } from './midiText';
import styles from './MidiSettings.module.css';
import { shortDate } from './progress';
import { outputChanged, setAudioOutput, usePracticeSettings } from './settings';
import { useCalibration } from './useMidi';

const m = strings.practice.midi;

/**
 * A bateria nos Ajustes (#294): o estado da conexão, o botão de conectar pelo Bluetooth e a
 * calibração do atraso, guardada neste aparelho.
 */
export function MidiSettings({
  portState,
  connection = midiConnection,
}: {
  portState: MidiState;
  connection?: MidiConnection;
}) {
  const settings = usePracticeSettings();
  const saved = settings.latency.midi;
  const output = settings.audioOutput;
  const changed = outputChanged(settings, 'midi');
  const { state, start, cancel } = useCalibration();
  const connected = portState.kind === 'connected';
  const running = state.status === 'running';

  let progress: string | null = null;
  if (state.status === 'running') {
    const p = state.progress;
    progress = !p
      ? m.starting
      : p.phase === 'count'
        ? m.counting(p.n, p.total)
        : m.measuring(p.n, p.total);
  }

  return (
    <section className={styles.section} aria-labelledby="practice-drums">
      <span className={styles.label} id="practice-drums">
        {m.section}
      </span>
      <p className={cx(styles.status, midiNeedsAction(portState) && styles.alert)} role="status">
        {midiStatusText(portState)}
      </p>
      {portState.kind === 'disconnected' && (
        <button
          type="button"
          className={styles.key}
          onClick={() => {
            void connection.connect();
          }}
        >
          {m.connect}
        </button>
      )}

      <div className={styles.latency}>
        <span className={styles.latencyTitle} id="practice-output">
          {m.outputTitle}
        </span>
        <span className={styles.segment} role="group" aria-labelledby="practice-output">
          {(['speaker', 'bluetooth'] as const).map((o) => (
            <button
              key={o}
              type="button"
              className={styles.segmentKey}
              aria-pressed={output === o}
              onClick={() => {
                setAudioOutput(o);
              }}
            >
              {o === 'speaker' ? m.outputSpeaker : m.outputBluetooth}
            </button>
          ))}
        </span>
        <p className={styles.hint}>
          {output === 'speaker' ? m.outputSpeakerHint : m.outputBluetoothHint}{' '}
          {m.outputDetectedHint}
        </p>
      </div>

      <div className={styles.latency}>
        <span className={styles.latencyHead}>
          <span className={styles.latencyTitle}>{m.latencyTitle}</span>
          <span className={styles.latencyValue}>
            {saved
              ? `${m.latencyValue(saved.ms, saved.spread)} · ${m.latencyDate(shortDate(saved.at))}`
              : m.latencyNone}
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
            {changed && (
              <p className={cx(styles.hint, styles.alert)} role="status">
                {m.outputChanged}
              </p>
            )}
            <p className={styles.hint}>{connected ? m.latencyHint : m.calibrateNeedsDrum}</p>
            {state.status === 'failed' && (
              <p className={cx(styles.hint, styles.alert)} role="alert">
                {m.failed(state.found, state.clicks)}
              </p>
            )}
            {state.status === 'done' && state.latency.spread > HIGH_SPREAD && (
              <p className={styles.hint} role="status">
                {m.latencyHigh}
              </p>
            )}
            <button type="button" className={styles.key} disabled={!connected} onClick={start}>
              {saved ? m.calibrateAgain : m.calibrate}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
