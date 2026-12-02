import { useState, type FormEvent } from 'react';

import { isApiError } from '../../api/client';
import type { SearchResult, Session } from '../../api/types';
import { errorMessage } from '../../app/useErrorToast';
import { formatDuration, formatEta } from '../../lib/format';
import { sessionPath } from '../../lib/session';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { TextField } from '../../ui/TextField';
import { useToast } from '../../ui/toastContext';
import { queueForecast, useJobs } from '../processing/hooks';
import { useReplaceSource } from '../session/hooks';
import { ArtistField } from './ArtistField';
import { DraftKeptError, useSeparate } from './hooks';
import { KindTag } from './KindTag';
import styles from './IdentityForm.module.css';
import { Thumbnail } from './Thumbnail';

interface IdentityFormProps {
  result: SearchResult;
  /**
   * `panel`: coluna direita do Adicionar do PC (#115), com o chip do artista e o selo Enter.
   * `sheet`: bottom sheet do celular (mostra o vídeo).
   */
  variant: 'panel' | 'sheet';
  /** Id do `<form>`: o Enter do painel manda separar de fora dele. */
  id?: string;
  /** Com o id quando foi para a fila (abre a tela da música); sem id quando ficou rascunho. */
  onSeparated: (sessionId?: string) => void;
  /**
   * Escolher outro vídeo (#82): a música que falhou. O vídeo escolhido substitui o dela, com o
   * artista e o título da música (não os do YouTube), sem criar outra.
   */
  replacing?: Session;
}

export function QueueForecast() {
  const { data: jobs } = useJobs();
  const { ahead, startsInS } = queueForecast(jobs ?? []);
  return (
    <div className={styles.forecast}>
      <Icon name="schedule" size={18} />
      {ahead === 0
        ? strings.identity.startsNow
        : strings.identity.ahead(ahead, formatEta(startsInS))}
    </div>
  );
}

/** Confirma artista e título (pré-preenchidos do YouTube) e manda separar. */
export function IdentityForm({ result, variant, id, onSeparated, replacing }: IdentityFormProps) {
  const [artist, setArtist] = useState(replacing?.artist ?? result.artist);
  const [title, setTitle] = useState(replacing?.title ?? result.title);
  const separate = useSeparate();
  const replace = useReplaceSource();
  const toast = useToast();
  const valid = artist.trim().length > 0 && title.trim().length > 0;
  // Depois de dar certo o form some (o sheet fecha): até lá, nada de mandar de novo. Na troca, a
  // música já está na fila e o `replacing` some, e um segundo toque criaria outra música.
  const pending =
    separate.isPending || replace.isPending || separate.isSuccess || replace.isSuccess;
  const replaceMode = replacing !== undefined || replace.isSuccess;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || pending) return;
    if (replacing) {
      replace.mutate(
        {
          id: replacing.id,
          source: {
            source_url: result.source_url,
            source_title: result.source_title,
            source_channel: result.source_channel,
            duration_s: result.duration_s,
            thumbnail_url: result.thumbnail_url,
            artist: artist.trim(),
            title: title.trim(),
          },
        },
        {
          onSuccess: (job) => {
            toast.show({ tone: 'good', message: strings.identity.queued(job.session.code) });
            onSeparated(job.session_id);
          },
          onError: (error) => {
            toast.show({ tone: 'bad', message: errorMessage(error) });
          },
        },
      );
      return;
    }
    separate.mutate(
      { result, identity: { artist: artist.trim(), title: title.trim() } },
      {
        onSuccess: (job) => {
          // A tela da música abre em seguida (ADR 0020): o toast não precisa de "Acompanhar".
          toast.show({ tone: 'good', message: strings.identity.queued(job.session.code) });
          onSeparated(job.session_id);
        },
        onError: (error) => {
          if (error instanceof DraftKeptError) {
            const reason = isApiError(error.cause) ? ` ${error.cause.message}` : '';
            toast.show({
              tone: 'bad',
              message: `${strings.identity.keptAsDraft(error.session.code)}.${reason}`,
              action: { label: strings.identity.continue, to: sessionPath(error.session.id) },
            });
            onSeparated();
            return;
          }
          toast.show({ tone: 'bad', message: errorMessage(error) });
        },
      },
    );
  };

  return (
    <form id={id} className={styles[variant]} onSubmit={onSubmit} noValidate>
      {variant === 'sheet' && (
        <div className={styles.video}>
          <Thumbnail result={result} size="md" preview />
          <div className={styles.videoText}>
            <div className={styles.videoTitle}>{result.source_title}</div>
            <div className={styles.videoMeta}>
              {[formatDuration(result.duration_s), result.source_channel]
                .filter(Boolean)
                .join(' · ')}
            </div>
            <KindTag kind={result.kind} />
          </div>
        </div>
      )}
      <h2 className={styles.title}>{strings.identity.title}</h2>
      <ArtistField value={artist} onChange={setArtist} usedChip={variant === 'panel'} />
      <TextField
        label={strings.identity.songTitle}
        value={title}
        autoComplete="off"
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      {variant === 'panel' && replacing && (
        <div className={styles.hint}>{strings.identity.prefilledSong}</div>
      )}
      {!valid && <div className={styles.invalid}>{strings.identity.required}</div>}
      {variant === 'panel' ? (
        // PC (#115): a previsão da fila à esquerda e Separar com o selo Enter à direita.
        <div className={styles.footer}>
          <QueueForecast />
          <Button type="submit" variant="primary" framed size="lg" disabled={!valid || pending}>
            {replaceMode ? strings.identity.replaceSeparate : strings.identity.separate}
            <kbd className={styles.enter} aria-hidden="true">
              {strings.add.enterKey}
            </kbd>
          </Button>
        </div>
      ) : (
        <>
          <QueueForecast />
          <Button
            type="submit"
            variant="primary"
            framed
            size="lg"
            icon="call_split"
            block
            disabled={!valid || pending}
          >
            {replaceMode ? strings.identity.replaceSeparate : strings.identity.separate}
          </Button>
        </>
      )}
    </form>
  );
}
