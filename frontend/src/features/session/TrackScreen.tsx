import type { Session } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { useSwapUrlParam, useUrlParam } from '../../app/useUrlParam';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';
import { BottomSheet, SheetAction } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { EditSessionDialog } from '../library/SessionDialogs';
import { EDIT_PARAM } from '../mixer/views';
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
import styles from './TrackScreen.module.css';

/** ⋯ (só "Editar artista e título" enquanto não há mixer), como o `acoes` do mixer. */
const ACTIONS_PARAM = 'acoes';

export interface TrackScreenProps {
  session: Session;
  /** Pronta vista ao vivo: "Abrir mixer" (sem virar o mixer sozinha). */
  onOpenMixer?: () => void;
  /** O mixer está carregando depois do toque em "Abrir mixer". */
  opening?: boolean;
}

/**
 * A tela de acompanhamento no celular (`R17-Acompanhar`, ADR 0026): a capa grande em LED, a fita
 * e o estado em texto, da fila até a pronta (ou a falha e a cancelada). Deitado (#136, ainda sem
 * desenho próprio), é a mesma tela em pé na coluna da casca, rolando.
 */
export function TrackScreen({ session, onOpenMixer, opening = false }: TrackScreenProps) {
  const track = useTrack(session);
  const goBack = useGoBack('/');
  const [actions, openActions, closeActions] = useUrlParam(ACTIONS_PARAM);
  const [edit, , closeEdit] = useUrlParam(EDIT_PARAM);
  const swap = useSwapUrlParam();
  const discard = useDiscard();
  const { phase, ahead } = track.state;

  return (
    <div className={styles.screen} aria-busy={track.working}>
      <div className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.mixer.back}
          onClick={goBack}
        />
        <Button
          variant="ghost"
          icon="more_horiz"
          iconOnly
          label={strings.mixer.simple.more}
          onClick={() => {
            openActions('1');
          }}
        />
      </div>

      <div className={styles.panel}>
        <TrackPanel scene={track.scene} size={272} />
      </div>

      <div className={styles.names}>
        <h1 className={styles.title}>{session.title}</h1>
        <p className={styles.meta}>
          {session.artist} · <span className={styles.mono}>{session.code}</span>
          {session.duration_s ? ` · ${formatDuration(session.duration_s)}` : ''}
        </p>
      </div>

      <TrackStatus track={track} className={styles.block} />
      <TrackTapeBlock track={track} session={session} rows={9} cell={6} className={styles.tape} />
      {phase === 'queued' && ahead && <AheadCard job={ahead} className={styles.card} />}
      {phase === 'failed' && <FailMessage session={session} className={styles.card} />}

      <div className={styles.spacer} />

      <div className={styles.foot}>
        {track.working && (
          <>
            <p className={styles.hint}>{hintText(track, false)}</p>
            <CancelButton track={track} className={styles.cancel} />
          </>
        )}
        {phase === 'ready' && onOpenMixer && (
          <OpenMixerButton onOpen={onOpenMixer} pending={opening} className={styles.open} />
        )}
        {(phase === 'failed' || phase === 'cancelled') && (
          <>
            <RetryButton session={session} className={styles.retry} />
            <div className={styles.row}>
              <OtherVideoLink session={session} className={styles.rowAction} />
              <DiscardButton onClick={discard.onOpen} className={styles.rowAction} />
            </div>
          </>
        )}
      </div>

      <BottomSheet open={actions !== null} onClose={closeActions} label={strings.mixer.simple.more}>
        <div className={styles.sheet}>
          <SheetAction
            icon="edit"
            label={strings.mixer.editIdentity}
            onSelect={() => {
              swap(ACTIONS_PARAM, EDIT_PARAM, '1');
            }}
          />
        </div>
      </BottomSheet>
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
