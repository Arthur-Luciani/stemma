import { drumSetup, type DrumSetup, type DrumSetupState } from '../../practice/DrumSetup';
import { midiConnection, type MidiConnection, type MidiState } from '../../practice/MidiConnection';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { CalibrationPanel } from './CalibrationPanel';
import styles from './InputSettings.module.css';
import { drumStatus, midiStatusText } from './midiText';
import { saveDrumCalibration, usePracticeSettings } from './settings';
import { toSaved } from './useCalibration';

const m = strings.practice.midi;

/**
 * A bateria nos Ajustes (#294, #334): a conexão pelo Bluetooth, o preparo do kit da Prática e a
 * calibração, uma por bateria, guardada neste aparelho.
 */
export function MidiSettings({
  portState,
  setupState,
  connection = midiConnection,
  setup = drumSetup,
}: {
  portState: MidiState;
  setupState: DrumSetupState;
  connection?: MidiConnection;
  setup?: DrumSetup;
}) {
  const { drums } = usePracticeSettings();
  const { kind, calibration } = drumStatus(portState, setupState, drums);
  // Sem calibração a bateria já está pronta para calibrar: aqui, isso não é problema.
  const alert = kind === 'disconnected' || kind === 'failed' || kind === 'unknown';
  const device = portState.kind === 'connected' ? portState.name : null;
  const profile = setupState.kind === 'ready' && device !== null ? setupState.profile : null;

  return (
    <section className={styles.section} aria-labelledby="practice-drums">
      <span className={styles.label} id="practice-drums">
        {m.section}
      </span>
      <p className={cx(styles.status, alert && styles.alert)} role="status">
        {midiStatusText(portState, setupState)}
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
      {kind === 'failed' && (
        <button
          type="button"
          className={styles.key}
          onClick={() => {
            setup.retry();
          }}
        >
          {m.prepareAgain}
        </button>
      )}
      <CalibrationPanel
        // Outra bateria é outra calibração: nada da anterior fica na tela.
        key={device}
        saved={calibration}
        none={m.calibrationNone}
        hint={
          profile !== null
            ? m.calibrationHint
            : device === null
              ? m.calibrateNeedsDrum
              : m.calibrateNeedsSetup
        }
        target={profile === null ? null : { output: 'drum_midi', profile }}
        onDone={(result) => {
          if (device !== null && profile !== null)
            saveDrumCalibration(device, { ...toSaved(result), profile, tapOn: 'click' });
        }}
      />
    </section>
  );
}
