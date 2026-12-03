import type { Job, Session } from '../../api/types';
import { formatDuration } from '../../lib/format';
import { displayName, replacePath } from '../../lib/session';
import { strings } from '../../strings';
import { Button, ButtonLink } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { DeleteSessionDialog } from '../library/SessionDialogs';
import { useCancelJob } from '../processing/hooks';
import { SessionCover } from './SessionCover';
import { useReprocessSession } from './hooks';
import { TrackPercent, TrackTape } from './TrackLeds';
import styles from './TrackParts.module.css';
import type { Track } from './useTrack';

/** Etapa, % (suavizada, pela cena) e o detalhe. O texto é o que o leitor de tela anuncia. */
export function TrackStatus({ track, className }: { track: Track; className?: string }) {
  const { texts, scene } = track;
  return (
    <div className={cx(styles.status, className)} role="status" aria-live="polite">
      <div className={styles.stageRow}>
        <span className={cx(styles.stage, texts.bad && styles.bad)} data-stage>
          {texts.stage}
        </span>
        <TrackPercent scene={scene} className={styles.pct} />
      </div>
      <p className={styles.detail}>{texts.detail}</p>
    </div>
  );
}

/** A fita com a legenda "0:00 · legenda · 4:28". */
export function TrackTapeBlock({
  track,
  session,
  rows,
  cell,
  className,
}: {
  track: Track;
  session: Session;
  rows: number;
  cell: number;
  className?: string;
}) {
  return (
    <div className={cx(styles.tapeBlock, className)}>
      <TrackTape scene={track.scene} rows={rows} cell={cell} />
      <div className={styles.tapeLegend}>
        <span>{formatDuration(0)}</span>
        <span>{track.texts.tape}</span>
        <span>{formatDuration(session.duration_s)}</span>
      </div>
    </div>
  );
}

/** Na fila: "Separando agora", com o ícone da música da vez acendendo e a % dela. */
export function AheadCard({ job, className }: { job: Job; className?: string }) {
  return (
    <div className={cx(styles.ahead, className)}>
      <SessionCover session={job.session} size={40} className={styles.aheadCover} />
      <div className={styles.aheadText}>
        <p className={styles.aheadLabel}>{strings.session.track.aheadLabel}</p>
        <p className={styles.aheadName}>{displayName(job.session)}</p>
      </div>
      <span className={styles.aheadPct}>{`${String(Math.round(job.progress))}%`}</span>
    </div>
  );
}

/** O motivo da falha (a cancelada não tem: ela não é defeito). */
export function FailMessage({ session, className }: { session: Session; className?: string }) {
  return (
    <p role="alert" className={cx(styles.fail, className)}>
      {session.error_message ?? strings.processing.failedFallback}
    </p>
  );
}

export function CancelButton({ track, className }: { track: Track; className?: string }) {
  const cancel = useCancelJob();
  const job = track.state.job;
  return (
    <Button
      variant="danger"
      size="lg"
      className={className}
      disabled={!job || cancel.isPending}
      onClick={() => {
        if (job) cancel.mutate(job.id);
      }}
    >
      {strings.session.track.cancel}
    </Button>
  );
}

export function RetryButton({ session, className }: { session: Session; className?: string }) {
  const retry = useReprocessSession();
  return (
    <Button
      variant="primary"
      size="lg"
      icon="refresh"
      className={className}
      disabled={retry.isPending}
      onClick={() => {
        retry.mutate(session.id);
      }}
    >
      {strings.common.retry}
    </Button>
  );
}

/** Toda falha (download, separação, cancelada): outro vídeo da mesma música (#82). */
export function OtherVideoLink({ session, className }: { session: Session; className?: string }) {
  return (
    <ButtonLink variant="secondary" size="lg" className={className} to={replacePath(session)}>
      {strings.session.track.otherVideo}
    </ButtonLink>
  );
}

export function DiscardButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <Button variant="danger" size="lg" className={className} onClick={onClick}>
      {strings.session.track.discard}
    </Button>
  );
}

export function DiscardDialog({
  session,
  open,
  onClose,
  onDeleted,
}: {
  session: Session;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  if (!open) return null;
  return <DeleteSessionDialog session={session} onClose={onClose} onDeleted={onDeleted} />;
}

export function OpenMixerButton({
  onOpen,
  pending,
  className,
}: {
  onOpen: () => void;
  pending: boolean;
  className?: string;
}) {
  return (
    <Button
      variant="primary"
      size="lg"
      className={className}
      disabled={pending}
      aria-busy={pending || undefined}
      onClick={onOpen}
    >
      {strings.session.track.openMixer}
    </Button>
  );
}
