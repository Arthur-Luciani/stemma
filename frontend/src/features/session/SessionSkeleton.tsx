import { useSwapUrlParam, useUrlParam } from '../../app/useUrlParam';
import { useGoBack } from '../../app/useGoBack';
import type { Session } from '../../api/types';
import { formatEta } from '../../lib/format';
import { displayName, replacePath } from '../../lib/session';
import { strings } from '../../strings';
import { BottomSheet, SheetAction } from '../../ui/BottomSheet';
import { Button, ButtonLink } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { ProgressBar } from '../../ui/ProgressBar';
import { useMediaQuery } from '../../ui/useMediaQuery';
import { DeleteSessionDialog, EditSessionDialog } from '../library/SessionDialogs';
import { JumpPlaceholder } from '../mixer/JumpGrid';
import { PresetKeys } from '../mixer/PresetKeys';
import { mixingPresets, usePresets } from '../mixer/presets';
import mixerStyles from '../mixer/SimpleMixer.module.css';
import { EDIT_PARAM, LANDSCAPE_QUERY } from '../mixer/views';
import { JobStages } from '../processing/JobStages';
import { startEstimates, useCancelJob, useJobs, useProcessingJobs } from '../processing/hooks';
import { useReprocessSession } from './hooks';
import { SessionCover } from './SessionCover';
import styles from './SessionSkeleton.module.css';

/** ⋯ (só "Editar artista e título" enquanto não há mixer), como o `acoes` do mixer A. */
const ACTIONS_PARAM = 'acoes';
/**
 * Descartar a música que falhou: o diálogo de excluir na URL, sem empilhar. Excluída, a tela volta
 * para a Biblioteca, e uma entrada empilhada levaria o back para a música que não existe mais.
 */
const DISCARD_PARAM = 'descartar';

const noop = () => undefined;

type SkeletonMode = 'active' | 'failed' | 'preparing';

/** O job de processamento ativo da música e o que vem depois dele na fila. */
function useActiveJob(sessionId: string) {
  const jobs = useProcessingJobs();
  const job = jobs.find(
    (j) => j.session_id === sessionId && (j.state === 'running' || j.state === 'queued'),
  );
  const next =
    job?.state === 'running' ? jobs.find((j) => j.state === 'queued' && j !== job) : undefined;
  const startsIn = job ? (startEstimates(jobs).get(job.id) ?? null) : null;
  return { job, next, startsIn };
}

/**
 * Em que etapa a música falhou ou foi cancelada: a do último job de processamento encerrado dela
 * (o dispensado também). `undefined` enquanto a fila carrega, para não marcar a etapa errada.
 */
function useFailedStage(sessionId: string): 'downloading' | 'separating' | undefined {
  const { data } = useJobs();
  if (!data) return undefined;
  const ended = data
    .filter(
      (j) =>
        j.kind === 'process' &&
        j.session_id === sessionId &&
        (j.state === 'failed' || j.state === 'cancelled'),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return ended?.stage === 'separating' ? 'separating' : 'downloading';
}

/**
 * A tela da música antes do mixer (#92): o esqueleto do mixer simples (A), no mesmo lugar.
 * - `active`: % grande, barra com retícula e etapas no visor; presets e "Ir para" tracejados;
 *   Cancelar no lugar do transporte.
 * - `failed`: moldura vermelha, "Falhou" e o motivo; Tentar de novo e Descartar.
 * - `preparing`: pronta, enquanto o mix e os stems carregam (em 100%, para não piscar).
 * Nunca toca no player: o engine só nasce com o mixer.
 */
export function SessionSkeleton({ session, mode }: { session: Session; mode: SkeletonMode }) {
  const landscape = useMediaQuery(LANDSCAPE_QUERY);
  const goBack = useGoBack('/');
  const [actions, openActions, closeActions] = useUrlParam(ACTIONS_PARAM);
  const [edit, , closeEdit] = useUrlParam(EDIT_PARAM);
  const [discard, openDiscard, closeDiscard] = useUrlParam(DISCARD_PARAM);
  const swap = useSwapUrlParam();
  const pinned = mixingPresets(usePresets()).pinned;
  const failed = mode === 'failed';

  return (
    <div
      className={cx(mixerStyles.screen, styles.screen, landscape && styles.scroll)}
      aria-busy={mode !== 'failed'}
    >
      <div className={mixerStyles.top}>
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

      <div className={mixerStyles.visorWrap}>
        <Frame tone={failed ? 'bad' : 'offset'} className={mixerStyles.visor}>
          <div className={mixerStyles.identity}>
            <SessionCover session={session} size={44} />
            <div className={mixerStyles.names}>
              <h1 className={mixerStyles.title}>{session.title}</h1>
              <p className={mixerStyles.meta}>
                {session.artist} · <span className={mixerStyles.mono}>{session.code}</span>
              </p>
            </div>
          </div>
          {failed ? (
            <FailedVisor session={session} />
          ) : (
            <ProgressVisor session={session} mode={mode} />
          )}
        </Frame>
      </div>

      <div className={mixerStyles.sectionHead}>
        <div className={mixerStyles.labelRow}>
          <h2 className={mixerStyles.label}>{strings.mixer.simple.presets}</h2>
          {!failed && (
            <span className={mixerStyles.aside}>{strings.session.skeleton.presetsLater}</span>
          )}
        </div>
      </div>
      <PresetKeys
        className={mixerStyles.block}
        keys={failed ? [] : pinned}
        value={null}
        onChange={noop}
        pending
      />

      {!failed && (
        <>
          <div className={mixerStyles.sectionHead}>
            <h2 className={mixerStyles.label}>{strings.mixer.simple.jumpTo}</h2>
          </div>
          <JumpPlaceholder className={mixerStyles.block} />
        </>
      )}

      <div className={mixerStyles.spacer} />

      <div className={styles.foot}>
        {failed ? (
          <FailedActions
            session={session}
            onDiscard={() => {
              openDiscard('1', { replace: true });
            }}
          />
        ) : (
          <ActiveActions session={session} mode={mode} />
        )}
      </div>

      <BottomSheet open={actions !== null} onClose={closeActions} label={strings.mixer.simple.more}>
        <div className={mixerStyles.sheetActions}>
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
      {discard !== null && (
        <DeleteSessionDialog session={session} onClose={closeDiscard} onDeleted={goBack} />
      )}
    </div>
  );
}

function ProgressVisor({ session, mode }: { session: Session; mode: SkeletonMode }) {
  const { job, startsIn } = useActiveJob(session.id);
  const t = strings.session.skeleton;
  const preparing = mode === 'preparing';
  const queued = !preparing && (job?.state === 'queued' || (!job && session.state === 'queued'));
  const pct = preparing ? 100 : Math.round(job?.progress ?? session.progress);
  const eta = formatEta(queued ? startsIn : job?.eta_s);
  const position = job?.position ?? null;

  return (
    <>
      <div className={mixerStyles.clock}>
        <span className={cx(mixerStyles.now, queued && styles.queued)}>
          {queued ? (position ? t.queued(position) : t.queuedUnknown) : `${String(pct)}%`}
        </span>
        <span className={styles.eta}>
          {preparing ? '' : eta ? (queued ? t.startsIn(eta) : t.remaining(eta)) : ''}
        </span>
      </div>
      <ProgressBar value={queued ? 0 : pct} label={strings.processing.progressLabel} size="lg" />
      <JobStages job={job} complete={preparing} />
    </>
  );
}

function FailedVisor({ session }: { session: Session }) {
  const stage = useFailedStage(session.id);
  return (
    <>
      <p className={styles.failedTitle}>{strings.states.failed}</p>
      <p role="alert" className={styles.failedBox}>
        {session.error_message ?? strings.processing.failedFallback}
      </p>
      <JobStages failedAt={stage} failed />
    </>
  );
}

function ActiveActions({ session, mode }: { session: Session; mode: SkeletonMode }) {
  const { job, next } = useActiveJob(session.id);
  const cancel = useCancelJob();
  const t = strings.session.skeleton;
  if (mode === 'preparing') {
    return (
      <p role="status" className={styles.preparing}>
        {t.preparing}
      </p>
    );
  }
  return (
    <>
      <p className={styles.hint}>
        {t.hint}
        {next ? ` ${t.next(displayName(next.session))}` : ''}
      </p>
      <Button
        variant="danger"
        size="lg"
        block
        className={styles.cancel}
        disabled={!job || cancel.isPending}
        onClick={() => {
          if (job) cancel.mutate(job.id);
        }}
      >
        {t.cancel}
      </Button>
    </>
  );
}

function FailedActions({ session, onDiscard }: { session: Session; onDiscard: () => void }) {
  const retry = useReprocessSession();
  return (
    <>
      <Button
        variant="primary"
        framed
        size="lg"
        icon="refresh"
        block
        className={styles.retry}
        disabled={retry.isPending}
        onClick={() => {
          retry.mutate(session.id);
        }}
      >
        {strings.common.retry}
      </Button>
      {/* Toda falha (download, separação, cancelada): outro vídeo da mesma música (#82). */}
      <div className={styles.failedRow}>
        <ButtonLink variant="secondary" size="lg" block to={replacePath(session)}>
          {strings.session.skeleton.otherVideo}
        </ButtonLink>
        <Button variant="danger" size="lg" block onClick={onDiscard}>
          {strings.session.skeleton.discard}
        </Button>
      </div>
    </>
  );
}
