import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';

import type { Session } from '../../api/types';
import { NotFound } from '../../app/RouteError';
import { errorMessage } from '../../app/useErrorToast';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { ErrorState } from '../../ui/EmptyState';
import { Frame } from '../../ui/Frame';
import { SkeletonList } from '../../ui/Skeleton';
import { StatusChip } from '../../ui/StatusChip';
import { TextField } from '../../ui/TextField';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { useToast } from '../../ui/toastContext';
import { ArtistField } from '../add/ArtistField';
import { QueueForecast } from '../add/IdentityForm';
import { MixerScreen } from '../mixer/MixerScreen';
import { useProcessingJobs } from '../processing/hooks';
import { ProcessingList } from '../processing/ProcessingList';
import { usePatchSession, useProcessSession, useOpenedSession, useReprocessSession } from './hooks';
import { SessionBack, SessionHeader } from './SessionHeader';
import styles from './SessionPage.module.css';
import { SessionSkeleton } from './SessionSkeleton';

/** Rascunho: confere a identidade e manda separar ("Continuar" da biblioteca). */
function DraftPanel({ session }: { session: Session }) {
  const [artist, setArtist] = useState(session.artist);
  const [title, setTitle] = useState(session.title);
  const patch = usePatchSession();
  const process = useProcessSession();
  const toast = useToast();
  const valid = artist.trim().length > 0 && title.trim().length > 0;
  const busy = patch.isPending || process.isPending;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || busy) return;
    const next = { artist: artist.trim(), title: title.trim() };
    try {
      if (next.artist !== session.artist || next.title !== session.title)
        await patch.mutateAsync({ id: session.id, patch: next });
    } catch (error) {
      toast.show({ tone: 'bad', message: errorMessage(error) });
      return;
    }
    process.mutate(session.id, {
      onSuccess: (job) => {
        toast.show({ tone: 'good', message: strings.identity.queued(job.session.code) });
      },
    });
  };

  return (
    <form className={styles.panel} onSubmit={(event) => void onSubmit(event)} noValidate>
      <p className={styles.hint}>{strings.session.draftHint}</p>
      <ArtistField value={artist} onChange={setArtist} showUsedHint />
      <TextField
        label={strings.identity.songTitle}
        value={title}
        autoComplete="off"
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      <QueueForecast />
      <Button
        type="submit"
        variant="primary"
        framed
        size="lg"
        icon="call_split"
        block
        disabled={!valid || busy}
      >
        {strings.identity.separate}
      </Button>
    </form>
  );
}

function ActivePanel({ session }: { session: Session }) {
  const jobs = useProcessingJobs().filter(
    (job) => job.session_id === session.id && (job.state === 'running' || job.state === 'queued'),
  );
  // O job ainda não chegou (fila recém-criada, /api/jobs carregando): o chip diz o estado.
  if (jobs.length === 0) return <StatusChip state={session.state} progress={session.progress} />;
  return <ProcessingList jobs={jobs} embedded />;
}

function FailedPanel({ session }: { session: Session }) {
  const retry = useReprocessSession();
  return (
    <div className={styles.panel}>
      <p className={styles.failedTitle}>{strings.states.failed}</p>
      <p role="alert" className={styles.failedBox}>
        {session.error_message ?? strings.processing.failedFallback}
      </p>
      <Button
        variant="primary"
        framed
        size="lg"
        icon="refresh"
        block
        disabled={retry.isPending}
        onClick={() => {
          retry.mutate(session.id);
        }}
      >
        {strings.common.retry}
      </Button>
    </div>
  );
}

/**
 * `/sessions/:id`: a tela da música (#92, ADR 0020). Uma só por música: o rascunho com a
 * identidade e Separar; processando ou com falha, o esqueleto do mixer (no PC, o cartão da #69
 * até a #85); pronta, o mixer. A virada acontece no lugar, pelo `/ws`, sem navegação.
 */
export function SessionPage() {
  const { id = '' } = useParams();
  const { query, session, notFound } = useOpenedSession(id);
  const isDesktop = useIsDesktop();

  if (notFound) return <NotFound />;
  if (query.isPending) {
    return (
      <div className={styles.page}>
        <SkeletonList rows={2} thumb={false} label={strings.app.loading} />
      </div>
    );
  }
  if (!session) {
    return (
      <div className={styles.page}>
        <ErrorState
          title={strings.errors.loadFailed}
          body={errorMessage(query.error)}
          action={
            <Button variant="secondary" onClick={() => void query.refetch()}>
              {strings.common.retry}
            </Button>
          }
        />
      </div>
    );
  }

  if (session.state === 'ready') {
    const fallback = isDesktop ? (
      <SessionCard session={session} />
    ) : (
      <SessionSkeleton session={session} mode="preparing" />
    );
    // Uma tela por sessão: trocar de sessão recria engine e mix do zero.
    return <MixerScreen key={session.id} session={session} fallback={fallback} />;
  }
  if (session.state === 'draft') {
    return (
      <div className={styles.page}>
        <SessionHeader session={session} />
        <DraftPanel key={session.id} session={session} />
        <SourceLink session={session} />
      </div>
    );
  }
  if (!isDesktop) {
    return (
      <SessionSkeleton
        key={session.id}
        session={session}
        mode={session.state === 'failed' ? 'failed' : 'active'}
      />
    );
  }
  return <SessionCard session={session} />;
}

/** PC (até a #85): o cartão com moldura da #69 faz as vezes de esqueleto. */
function SessionCard({ session }: { session: Session }) {
  return (
    <div className={styles.page}>
      <SessionBack />
      <Frame tone={session.state === 'failed' ? 'bad' : 'offset'} className={styles.card}>
        <SessionHeader session={session} showChip={false} showBack={false} />
        {session.state === 'failed' ? (
          <FailedPanel session={session} />
        ) : session.state === 'ready' ? (
          <p role="status" className={styles.hint}>
            {strings.session.skeleton.preparing}
          </p>
        ) : (
          <ActivePanel session={session} />
        )}
      </Frame>
      <SourceLink session={session} />
    </div>
  );
}

function SourceLink({ session }: { session: Session }) {
  return (
    <a className={styles.source} href={session.source_url} target="_blank" rel="noreferrer">
      {strings.session.source}
    </a>
  );
}
