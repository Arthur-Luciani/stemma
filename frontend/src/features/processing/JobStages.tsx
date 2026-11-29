import type { Job } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import styles from './JobStages.module.css';

type StepState = 'done' | 'current' | 'todo';

function Step({ label, state }: { label: string; state: StepState }) {
  return (
    <div className={cx(styles.step, styles[state])}>
      {state === 'done' && <Icon name="check" size={18} className={styles.check} />}
      <span className={styles.label}>{label}</span>
    </div>
  );
}

/** Baixado → Separando NN% → Pronto, em três células (feita, atual, pendente). */
export function JobStages({ job, compact }: { job: Job; compact?: boolean }) {
  const pct = Math.round(job.progress);
  const separating = job.stage === 'separating';
  const done = job.state === 'done';

  return (
    <div className={cx(styles.stages, compact && styles.compact)}>
      <Step
        label={
          separating || done
            ? strings.processing.downloaded
            : `${strings.processing.downloading} ${String(pct)}%`
        }
        state={separating || done ? 'done' : 'current'}
      />
      <Step
        label={
          separating
            ? `${strings.processing.separating} ${String(pct)}%`
            : strings.processing.separating
        }
        state={done ? 'done' : separating ? 'current' : 'todo'}
      />
      <Step label={strings.processing.ready} state={done ? 'done' : 'todo'} />
    </div>
  );
}
