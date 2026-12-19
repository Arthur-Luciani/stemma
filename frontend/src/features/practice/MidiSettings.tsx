import { VARIACAO_ALTA } from '../../practice/ports/calibracao';
import { portaMidi, type EstadoMidi, type PortaMidi } from '../../practice/ports/midi';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { canConnectBluetooth, midiNeedsAction, midiStatusText } from './midiText';
import styles from './MidiSettings.module.css';
import { shortDate } from './progress';
import { usePracticeSettings } from './settings';
import { useCalibration } from './useMidi';

const m = strings.practice.midi;

/**
 * A bateria nos Ajustes (#294): o estado da conexão, o botão de conectar pelo Bluetooth e a
 * calibração do atraso, guardada neste aparelho.
 */
export function MidiSettings({
  estado,
  port = portaMidi,
}: {
  estado: EstadoMidi;
  port?: PortaMidi;
}) {
  const saved = usePracticeSettings().latency.midi;
  const { state, start, cancel } = useCalibration(port);
  const connected = estado.tipo === 'conectado';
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
    <section className={styles.section} aria-labelledby="pratica-bateria">
      <span className={styles.label} id="pratica-bateria">
        {m.section}
      </span>
      <p className={cx(styles.status, midiNeedsAction(estado) && styles.alert)} role="status">
        {midiStatusText(estado)}
      </p>
      {canConnectBluetooth(estado) && (
        <button
          type="button"
          className={styles.key}
          onClick={() => {
            void port.conectarBluetooth();
          }}
        >
          {m.connect}
        </button>
      )}

      <div className={styles.latency}>
        <span className={styles.latencyHead}>
          <span className={styles.latencyTitle}>{m.latencyTitle}</span>
          <span className={styles.latencyValue}>
            {saved
              ? `${m.latencyValue(saved.ms, saved.variacao)} · ${m.latencyDate(shortDate(saved.at))}`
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
            <p className={styles.hint}>{connected ? m.latencyHint : m.calibrateNeedsDrum}</p>
            {state.status === 'failed' && (
              <p className={cx(styles.hint, styles.alert)} role="alert">
                {m.failed(state.encontradas, state.cliques)}
              </p>
            )}
            {state.status === 'done' && state.latencia.variacao > VARIACAO_ALTA && (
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
