import { useGoBack } from '../../app/useGoBack';
import { useUrlParam } from '../../app/useUrlParam';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { EditSessionDialog } from '../library/SessionDialogs';
import { EDIT_PARAM } from '../mixer/views';
import styles from './DesktopTrackScreen.module.css';
import { TrackPanel } from './TrackLeds';
import {
  AheadCard,
  CancelButton,
  DiscardButton,
  DiscardDialog,
  FailMessage,
  OpenMixerButton,
  OtherVideoLink,
  RetryButton,
  TrackStatus,
  TrackTapeBlock,
} from './TrackParts';
import { hintText, useDiscard, useTrack } from './useTrack';
import type { TrackScreenProps } from './TrackScreen';

/**
 * A tela de acompanhamento no PC (`R17-Acompanhar-PC`, ADR 0026): a capa de 480 px à esquerda;
 * à direita o título (com o lápis), "Ver no YouTube", o estado, a fita e as ações.
 */
export function DesktopTrackScreen({ session, onOpenMixer, opening = false }: TrackScreenProps) {
  const track = useTrack(session);
  const goBack = useGoBack('/');
  const [edit, openEdit, closeEdit] = useUrlParam(EDIT_PARAM);
  const discard = useDiscard();
  const { phase, ahead } = track.state;

  return (
    <div className={styles.screen} aria-busy={track.working}>
      <header className={styles.header}>
        <Button variant="ghost" icon="chevron_left" onClick={goBack}>
          {strings.session.track.library}
        </Button>
      </header>

      <div className={styles.main}>
        <TrackPanel scene={track.scene} className={styles.panel} />

        <div className={styles.side}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{session.title}</h1>
            <Button
              variant="ghost"
              size="sm"
              icon="edit"
              iconOnly
              label={strings.mixer.editIdentity}
              onClick={() => {
                openEdit('1');
              }}
            />
          </div>
          <p className={styles.meta}>
            {session.artist} · <span className={styles.mono}>{session.code}</span>
            {session.duration_s ? ` · ${formatDuration(session.duration_s)}` : ''} ·{' '}
            <a className={styles.source} href={session.source_url} target="_blank" rel="noreferrer">
              {strings.session.source}
            </a>
          </p>

          <TrackStatus track={track} className={styles.status} />
          <TrackTapeBlock
            track={track}
            session={session}
            rows={12}
            cell={7}
            className={styles.tape}
          />
          {phase === 'queued' && ahead && <AheadCard job={ahead} className={styles.card} />}
          {phase === 'failed' && <FailMessage session={session} className={styles.card} />}

          <div className={styles.spacer} />

          <div className={styles.actions}>
            {track.working && (
              <>
                <p className={styles.hint}>{hintText(track, true)}</p>
                <CancelButton track={track} className={styles.action} />
              </>
            )}
            {phase === 'ready' && onOpenMixer && (
              <OpenMixerButton onOpen={onOpenMixer} pending={opening} className={styles.open} />
            )}
            {(phase === 'failed' || phase === 'cancelled') && (
              <>
                <RetryButton session={session} className={styles.action} />
                <OtherVideoLink session={session} className={styles.action} />
                <DiscardButton onClick={discard.onOpen} className={styles.action} />
              </>
            )}
          </div>
        </div>
      </div>

      {edit !== null && <EditSessionDialog session={session} onClose={closeEdit} />}
      <DiscardDialog
        session={session}
        open={discard.open}
        onClose={discard.onClose}
        onDeleted={goBack}
      />
    </div>
  );
}
