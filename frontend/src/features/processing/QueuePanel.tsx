import { useNavigate } from 'react-router';

import type { Job } from '../../api/types';
import { formatAgo, formatEta } from '../../lib/format';
import { displayName, replacePath, sessionPath } from '../../lib/session';
import { ordinal, strings } from '../../strings';
import { Button, ButtonLink } from '../../ui/Button';
import { ProgressBar } from '../../ui/ProgressBar';
import { useAddLinkState } from '../library/background';
import { useReprocessSession } from '../session/hooks';
import { SessionCover } from '../session/SessionCover';
import { startEstimates, useCancelJob, useDiscardJob } from './hooks';
import { JobStages } from './JobStages';
import styles from './QueuePanel.module.css';

function Running({ job }: { job: Job }) {
  const cancel = useCancelJob();
  const eta = formatEta(job.eta_s);
  const sub = [job.session.artist, eta ? strings.session.skeleton.remaining(eta) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className={styles.current}>
      <div className={styles.line}>
        <SessionCover session={job.session} size={44} />
        <span className={styles.text}>
          <span className={styles.title}>{job.session.title}</span>
          <span className={styles.sub}>{sub}</span>
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={cancel.isPending}
          onClick={() => {
            cancel.mutate(job.id);
          }}
        >
          {strings.processing.cancel}
        </Button>
      </div>
      <JobStages job={job} list />
      <ProgressBar value={Math.round(job.progress)} label={strings.processing.progressLabel} thin />
    </li>
  );
}

function Queued({ job, startsInS }: { job: Job; startsInS: number | null | undefined }) {
  const cancel = useCancelJob();
  const eta = formatEta(startsInS);
  const sub = [
    job.session.artist,
    strings.processing.waiting,
    eta ? strings.session.skeleton.startsIn(eta) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className={styles.row}>
      <span className={styles.position}>{ordinal(job.position ?? 1)}</span>
      <span className={styles.text}>
        <span className={styles.name}>{job.session.title}</span>
        <span className={styles.sub}>{sub}</span>
      </span>
      <Button
        variant="secondary"
        size="sm"
        aria-label={strings.processing.removeLabel(job.session.title)}
        disabled={cancel.isPending}
        onClick={() => {
          cancel.mutate(job.id);
        }}
      >
        {strings.processing.remove}
      </Button>
    </li>
  );
}

function Failed({ job }: { job: Job }) {
  const addState = useAddLinkState();
  const retry = useReprocessSession();
  const discard = useDiscardJob();
  const message =
    job.error_message ?? job.session.error_message ?? strings.processing.failedFallback;
  return (
    <li className={styles.failed}>
      <div className={styles.line}>
        <span className={styles.position}>
          <span className={styles.badMark} aria-hidden="true" />
        </span>
        <span className={styles.text}>
          <span className={styles.name}>{displayName(job.session)}</span>
          <span className={styles.bad}>{strings.processing.failedLine(message)}</span>
        </span>
        <Button
          variant="ghost"
          size="sm"
          icon="close"
          iconOnly
          label={strings.processing.discardLabel(job.session.title)}
          disabled={discard.isPending}
          onClick={() => {
            discard.mutate(job.id);
          }}
        />
      </div>
      <div className={styles.actions}>
        <Button
          variant="primary"
          size="sm"
          disabled={retry.isPending}
          onClick={() => {
            retry.mutate(job.session_id);
          }}
        >
          {strings.common.retry}
        </Button>
        {/* O vídeo errado (#82): o Adicionar já buscando artista e título, em modo troca. */}
        <ButtonLink to={replacePath(job.session)} state={addState} variant="secondary" size="sm">
          {strings.session.skeleton.otherVideo}
        </ButtonLink>
      </div>
    </li>
  );
}

function Done({ job }: { job: Job }) {
  const discard = useDiscardJob();
  return (
    <li className={styles.row}>
      <SessionCover session={job.session} size={36} />
      <span className={styles.text}>
        <span className={styles.name}>{displayName(job.session)}</span>
        <span className={styles.sub}>
          {strings.processing.readyAgo(formatAgo(job.finished_at ?? job.created_at))}
        </span>
      </span>
      <ButtonLink
        variant="primary"
        size="sm"
        to={sessionPath(job.session_id)}
        viewTransition
        onClick={() => {
          discard.mutate(job.id);
        }}
      >
        {strings.processing.openMixer}
      </ButtonLink>
    </li>
  );
}

/**
 * A fila aberta do dock do PC (#114, painel): a música atual com as etapas e Cancelar, as
 * próximas com Remover, a falha com Tentar de novo e Escolher outro vídeo, a pronta recente
 * com Abrir mixer, e "Ver em andamento na lista".
 */
export function QueueList({
  jobs,
  onShowActive,
}: {
  jobs: readonly Job[];
  onShowActive: () => void;
}) {
  const navigate = useNavigate();
  const starts = startEstimates(jobs);
  return (
    <>
      <ul className={styles.list}>
        {jobs.map((job) => {
          switch (job.state) {
            case 'running':
              return <Running key={job.id} job={job} />;
            case 'queued':
              return <Queued key={job.id} job={job} startsInS={starts.get(job.id)} />;
            case 'failed':
              return <Failed key={job.id} job={job} />;
            case 'done':
              return <Done key={job.id} job={job} />;
            case 'cancelled':
              return null;
          }
        })}
      </ul>
      <button
        type="button"
        className={styles.showActive}
        onClick={() => {
          onShowActive();
          void navigate('/?f=active');
        }}
      >
        {strings.processing.showActive}
      </button>
    </>
  );
}
