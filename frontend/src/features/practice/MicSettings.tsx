import type { MicState } from '../../practice/ports/mic';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { CalibrationPanel } from './CalibrationPanel';
import styles from './InputSettings.module.css';
import { micStatusText } from './micText';
import { updatePracticeSettings, usePracticeSettings } from './settings';
import { toSaved } from './useCalibration';

const m = strings.practice.mic;

/**
 * O microfone nos Ajustes (#298, #334): o estado (a permissão) e a calibração, guardada neste
 * aparelho.
 */
export function MicSettings({ portState }: { portState: MicState }) {
  const saved = usePracticeSettings().mic;
  const ready = portState.kind === 'ready';
  // Depois de um erro ao gravar, calibrar de novo tenta ligar o microfone outra vez.
  const canCalibrate = ready || portState.kind === 'error';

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
      <CalibrationPanel
        saved={saved?.calibration}
        none={m.calibrationNone}
        hint={canCalibrate ? m.calibrationHint : m.calibrateNeedsMic}
        target={canCalibrate ? { output: 'speaker' } : null}
        onDone={(result) => {
          if (result.profile)
            updatePracticeSettings({ mic: { ...result.profile, calibration: toSaved(result) } });
        }}
      />
    </section>
  );
}
