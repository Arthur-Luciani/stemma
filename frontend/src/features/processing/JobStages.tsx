import type { ReactNode } from 'react';

import type { Job } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import styles from './JobStages.module.css';

type StepState = 'done' | 'current' | 'todo' | 'failed';

function Step({ label, state, list }: { label: string; state: StepState; list?: boolean }) {
  if (list) {
    return (
      <li className={cx(styles.item, styles[`item_${state}`])}>
        <span className={styles.mark} aria-hidden="true" />
        {label}
      </li>
    );
  }
  return (
    <div className={cx(styles.step, styles[state])}>
      {state === 'done' && <Icon name="check" size={18} className={styles.check} />}
      {state === 'failed' && <Icon name="priority_high" size={18} className={styles.check} />}
      <span className={styles.label}>{label}</span>
    </div>
  );
}

function Stages({ list, children }: { list?: boolean; children: ReactNode }) {
  if (list) return <ol className={styles.list}>{children}</ol>;
  return <div className={styles.stages}>{children}</div>;
}

/**
 * Baixado → Separando NN% → Pronto, em três células (feita, atual, pendente). Na fila, as três
 * pendentes. `failedAt` (tela da música que falhou, #92): a etapa do erro em vermelho.
 */
export function JobStages({
  job,
  failedAt,
  failed,
  complete,
  list,
}: {
  job?: Job;
  /** Fila do PC (#114, painel): lista com a marca quadrada (feita, meia, vazia). */
  list?: boolean;
  failedAt?: 'downloading' | 'separating';
  /** Na falha, mas sem saber ainda a etapa (a fila carregando): as 3 pendentes. */
  failed?: boolean;
  /** As 3 feitas: a música ficou pronta e o mixer ainda carrega (#92). */
  complete?: boolean;
}) {
  if (failedAt) {
    const inSeparation = failedAt === 'separating';
    return (
      <Stages list={list}>
        <Step
          list={list}
          label={inSeparation ? strings.processing.downloaded : strings.processing.downloading}
          state={inSeparation ? 'done' : 'failed'}
        />
        <Step
          label={strings.processing.separating}
          state={inSeparation ? 'failed' : 'todo'}
          list={list}
        />
        <Step label={strings.processing.ready} state="todo" list={list} />
      </Stages>
    );
  }
  if (complete) {
    return (
      <Stages list={list}>
        <Step label={strings.processing.downloaded} state="done" list={list} />
        <Step label={strings.processing.separating} state="done" list={list} />
        <Step label={strings.processing.ready} state="done" list={list} />
      </Stages>
    );
  }
  if (failed || !job || job.state === 'queued') {
    return (
      <Stages list={list}>
        <Step label={strings.processing.downloading} state="todo" list={list} />
        <Step label={strings.processing.separating} state="todo" list={list} />
        <Step label={strings.processing.ready} state="todo" list={list} />
      </Stages>
    );
  }
  const pct = Math.round(job.progress);
  const separating = job.stage === 'separating';
  const done = job.state === 'done';

  return (
    <Stages list={list}>
      <Step
        list={list}
        label={
          separating || done
            ? strings.processing.downloaded
            : `${strings.processing.downloading} ${String(pct)}%`
        }
        state={separating || done ? 'done' : 'current'}
      />
      <Step
        list={list}
        label={
          separating
            ? `${strings.processing.separating} ${String(pct)}%`
            : strings.processing.separating
        }
        state={done ? 'done' : separating ? 'current' : 'todo'}
      />
      <Step label={strings.processing.ready} state={done ? 'done' : 'todo'} list={list} />
    </Stages>
  );
}
