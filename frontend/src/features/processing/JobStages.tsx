import type { Job } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import styles from './JobStages.module.css';

type StepState = 'done' | 'current' | 'todo' | 'failed';

function Step({ label, state }: { label: string; state: StepState }) {
  return (
    <div className={cx(styles.step, styles[state])}>
      {state === 'done' && <Icon name="check" size={18} className={styles.check} />}
      {state === 'failed' && <Icon name="priority_high" size={18} className={styles.check} />}
      <span className={styles.label}>{label}</span>
    </div>
  );
}

/**
 * Baixado → Separando NN% → Pronto, em três células (feita, atual, pendente). Na fila, as três
 * pendentes. `failedAt` (tela da música que falhou, #92): a etapa do erro em vermelho.
 */
export function JobStages({
  job,
  compact,
  failedAt,
  failed,
  complete,
}: {
  job?: Job;
  compact?: boolean;
  failedAt?: 'downloading' | 'separating';
  /** Na falha, mas sem saber ainda a etapa (a fila carregando): as 3 pendentes. */
  failed?: boolean;
  /** As 3 feitas: a música ficou pronta e o mixer ainda carrega (#92). */
  complete?: boolean;
}) {
  if (failedAt) {
    const inSeparation = failedAt === 'separating';
    return (
      <div className={cx(styles.stages, compact && styles.compact)}>
        <Step
          label={inSeparation ? strings.processing.downloaded : strings.processing.downloading}
          state={inSeparation ? 'done' : 'failed'}
        />
        <Step label={strings.processing.separating} state={inSeparation ? 'failed' : 'todo'} />
        <Step label={strings.processing.ready} state="todo" />
      </div>
    );
  }
  if (complete) {
    return (
      <div className={cx(styles.stages, compact && styles.compact)}>
        <Step label={strings.processing.downloaded} state="done" />
        <Step label={strings.processing.separating} state="done" />
        <Step label={strings.processing.ready} state="done" />
      </div>
    );
  }
  if (failed || !job || job.state === 'queued') {
    return (
      <div className={cx(styles.stages, compact && styles.compact)}>
        <Step label={strings.processing.downloading} state="todo" />
        <Step label={strings.processing.separating} state="todo" />
        <Step label={strings.processing.ready} state="todo" />
      </div>
    );
  }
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
