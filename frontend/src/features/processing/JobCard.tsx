import type { Job } from '../../api/types';
import { formatAgo, formatEta } from '../../lib/format';
import { displayName, sessionPath } from '../../lib/session';
import { ordinal, strings } from '../../strings';
import { Button, ButtonLink } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { ProgressBar } from '../../ui/ProgressBar';
import { useReprocessSession } from '../session/hooks';
import { SessionCover } from '../session/SessionCover';
import { suggestsYtDlpUpdate } from '../ytdlp/status';
import { YtDlpHint } from '../ytdlp/YtDlpHint';
import { useCancelJob, useDiscardJob } from './hooks';
import styles from './JobCard.module.css';
import { JobStages } from './JobStages';

interface JobCardProps {
  job: Job;
  /** Versão do dock do desktop (mais densa). */
  compact?: boolean;
  /** Na tela da música, dentro do cartão com moldura: sem borda, % grande e barra com retícula. */
  embedded?: boolean;
  /** Dentro do sheet: links substituem a entrada do histórico que abriu o sheet. */
  replaceOnNavigate?: boolean;
  /** Na fila: quando a GPU deve chegar neste job (ETA do job da frente). */
  startsInS?: number | null;
}

function RunningCard({ job, compact, embedded }: JobCardProps) {
  const cancel = useCancelJob();
  const eta = formatEta(job.eta_s);
  const pct = Math.round(job.progress);
  const cancelButton = (
    <Button
      variant={embedded ? 'danger' : 'ghost'}
      size={embedded ? 'lg' : 'sm'}
      block={embedded}
      disabled={cancel.isPending}
      onClick={() => {
        cancel.mutate(job.id);
      }}
    >
      {strings.processing.cancel}
    </Button>
  );
  if (embedded) {
    return (
      <div className={cx(styles.card, styles.running, styles.embedded)}>
        <div className={styles.big}>
          <span className={styles.pct}>{`${String(pct)}%`}</span>
          <span className={styles.bigEta}>{eta ? strings.processing.remaining(eta) : ''}</span>
        </div>
        <ProgressBar value={pct} label={strings.processing.progressLabel} size="lg" />
        <JobStages job={job} />
        {cancelButton}
      </div>
    );
  }
  return (
    <div className={cx(styles.card, styles.running, compact && styles.compact)}>
      <div className={styles.head}>
        <span className={styles.code}>{job.session.code}</span>
        <span className={styles.now}>{strings.processing.now}</span>
      </div>
      <div className={styles.nameRow}>
        <SessionCover session={job.session} size={36} />
        <div className={styles.name}>{displayName(job.session)}</div>
      </div>
      <ProgressBar value={pct} label={strings.processing.progressLabel} thin />
      <JobStages job={job} compact={compact} />
      <div className={styles.footer}>
        <span className={styles.eta}>{eta ? strings.processing.remaining(eta) : ''}</span>
        {cancelButton}
      </div>
    </div>
  );
}

function QueuedCard({ job, compact, embedded, startsInS }: JobCardProps) {
  const cancel = useCancelJob();
  const eta = formatEta(startsInS);
  const name = displayName(job.session);
  return (
    <div
      className={cx(
        styles.card,
        styles.row,
        compact && styles.compact,
        embedded && styles.embedded,
      )}
    >
      <span className={styles.position}>{ordinal(job.position ?? 1)}</span>
      <SessionCover session={job.session} size={36} />
      <div className={styles.text}>
        <div className={styles.name}>{name}</div>
        <div className={styles.meta}>
          {compact ? strings.processing.inQueue : strings.processing.queuedStarts(eta)}
        </div>
      </div>
      <Button
        variant="ghost"
        icon="close"
        iconOnly
        label={strings.processing.cancelQueued(name)}
        disabled={cancel.isPending}
        onClick={() => {
          cancel.mutate(job.id);
        }}
      />
    </div>
  );
}

function FailedCard({ job, compact }: JobCardProps) {
  const retry = useReprocessSession();
  const discard = useDiscardJob();
  const message =
    job.error_message ?? job.session.error_message ?? strings.processing.failedFallback;
  return (
    <div className={cx(styles.card, styles.failed, compact && styles.compact)}>
      <div className={styles.head}>
        <SessionCover session={job.session} size={36} />
        <span className={styles.name}>{displayName(job.session)}</span>
        <span className={styles.code}>{job.session.code}</span>
      </div>
      <div className={styles.error}>{message}</div>
      {suggestsYtDlpUpdate(job.error_code ?? job.session.error_code) && <YtDlpHint />}
      <div className={styles.actions}>
        <Button
          variant="secondary"
          size="sm"
          icon="refresh"
          disabled={retry.isPending}
          onClick={() => {
            retry.mutate(job.session_id);
          }}
        >
          {strings.common.retry}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={discard.isPending}
          onClick={() => {
            discard.mutate(job.id);
          }}
        >
          {strings.processing.discard}
        </Button>
      </div>
    </div>
  );
}

function DoneCard({ job, compact, replaceOnNavigate }: JobCardProps) {
  const discard = useDiscardJob();
  return (
    <div className={cx(styles.card, styles.row, compact && styles.compact)}>
      <SessionCover session={job.session} size={36} />
      <div className={styles.text}>
        <div className={styles.name}>{displayName(job.session)}</div>
        <div className={styles.meta}>
          {strings.processing.readyAgo(formatAgo(job.finished_at ?? job.created_at))}
        </div>
      </div>
      <ButtonLink
        variant="primary"
        size="sm"
        to={sessionPath(job.session_id)}
        replace={replaceOnNavigate}
        onClick={() => {
          discard.mutate(job.id);
        }}
      >
        {strings.processing.openMixer}
      </ButtonLink>
    </div>
  );
}

/** Um job no sheet (celular) ou no dock (desktop), com as ações do seu estado. */
export function JobCard(props: JobCardProps) {
  switch (props.job.state) {
    case 'running':
      return <RunningCard {...props} />;
    case 'queued':
      return <QueuedCard {...props} />;
    case 'failed':
      return <FailedCard {...props} />;
    case 'done':
      return <DoneCard {...props} />;
    case 'cancelled':
      return null;
  }
}
