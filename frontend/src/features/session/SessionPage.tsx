import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';

import type { Session } from '../../api/types';
import { NotFound } from '../../app/RouteError';
import { errorMessage } from '../../app/useErrorToast';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { ErrorState } from '../../ui/EmptyState';
import { SkeletonList } from '../../ui/Skeleton';
import { TextField } from '../../ui/TextField';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { useToast } from '../../ui/toastContext';
import { ArtistField } from '../add/ArtistField';
import { QueueForecast } from '../add/IdentityForm';
import { MixerScreen } from '../mixer/MixerScreen';
import { usePatchSession, useProcessSession, useOpenedSession } from './hooks';
import { SessionHeader } from './SessionHeader';
import styles from './SessionPage.module.css';
import { DesktopSkeleton } from './DesktopSkeleton';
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

/**
 * `/sessions/:id`: a tela da música (#92, ADR 0020). Uma só por música: o rascunho com a
 * identidade e Separar; processando ou com falha, o esqueleto do mixer (no PC, o do mixer do PC,
 * #116); pronta, o mixer. A virada acontece no lugar, pelo `/ws`, sem navegação.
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
      <DesktopSkeleton session={session} mode="preparing" />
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
  const mode = session.state === 'failed' ? 'failed' : 'active';
  return isDesktop ? (
    <DesktopSkeleton key={session.id} session={session} mode={mode} />
  ) : (
    <SessionSkeleton key={session.id} session={session} mode={mode} />
  );
}

function SourceLink({ session }: { session: Session }) {
  return (
    <a className={styles.source} href={session.source_url} target="_blank" rel="noreferrer">
      {strings.session.source}
    </a>
  );
}
