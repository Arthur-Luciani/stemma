import type { Session } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { useUrlParam } from '../../app/useUrlParam';
import { STEMS } from '../../audio/stems';
import { formatEta } from '../../lib/format';
import { displayName, replacePath } from '../../lib/session';
import { strings } from '../../strings';
import { Button, ButtonLink } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { ProgressBar } from '../../ui/ProgressBar';
import { DeleteSessionDialog, EditSessionDialog } from '../library/SessionDialogs';
import mixerStyles from '../mixer/DesktopMixer.module.css';
import { PresetKeys } from '../mixer/PresetKeys';
import { mixingPresets, usePresets } from '../mixer/presets';
import { EDIT_PARAM, stemLabel } from '../mixer/views';
import { JobStages } from '../processing/JobStages';
import { useCancelJob } from '../processing/hooks';
import fill from '../../ui/Fill.module.css';
import styles from './DesktopSkeleton.module.css';
import { useReprocessSession } from './hooks';
import { SessionCover } from './SessionCover';
import { DISCARD_PARAM, useActiveJob, useFailedStage, type SkeletonMode } from './skeleton';

const noop = () => undefined;

/**
 * A tela da música no PC antes do mixer (#116): o esqueleto do mixer do PC, no mesmo lugar, como
 * o do celular (#92). Processando: % grande, barra e Cancelar no transporte com moldura, etapas
 * em cima das faixas tracejadas. Falha: moldura vermelha, "Falhou", o motivo, Tentar de novo,
 * Escolher outro vídeo (#82) e Descartar. `preparing`: pronta, enquanto o mix carrega (100%).
 * Nunca toca no player.
 */
export function DesktopSkeleton({
  session,
  mode,
  filling = false,
}: {
  session: Session;
  mode: SkeletonMode;
  /** A separação terminou com a tela aberta: os tracejados se preenchem (#68). */
  filling?: boolean;
}) {
  const goBack = useGoBack('/');
  const [edit, openEdit, closeEdit] = useUrlParam(EDIT_PARAM);
  const [discard, openDiscard, closeDiscard] = useUrlParam(DISCARD_PARAM);
  const pinned = mixingPresets(usePresets()).pinned;
  const failed = mode === 'failed';

  return (
    <div className={cx(mixerStyles.mixer, filling && fill.filling)} aria-busy={!failed}>
      <header className={mixerStyles.header}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.mixer.back}
          className={mixerStyles.back}
          onClick={goBack}
        />
        <SessionCover session={session} size={72} doorTarget />
        <div className={mixerStyles.identity}>
          <div className={mixerStyles.titleRow}>
            <h1 className={mixerStyles.title}>{session.title}</h1>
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
          <div className={mixerStyles.meta}>
            {session.artist} · <span className={mixerStyles.mono}>{session.code}</span>
          </div>
        </div>
        <div className={mixerStyles.presets}>
          {!failed && <span className={styles.later}>{strings.session.skeleton.presetsLater}</span>}
          <PresetKeys size="pc" keys={failed ? [] : pinned} value={null} onChange={noop} pending />
        </div>
      </header>

      <Frame tone={failed ? 'bad' : 'offset'} className={cx(mixerStyles.transport, styles.visor)}>
        {failed ? (
          <FailedVisor session={session} />
        ) : (
          <ProgressVisor session={session} mode={mode} />
        )}
      </Frame>

      <div className={mixerStyles.body}>
        <div className={mixerStyles.lanesArea}>
          <div className={styles.stages}>
            {failed ? (
              <FailedStages session={session} />
            ) : (
              <ActiveStages session={session} mode={mode} />
            )}
          </div>
          <div className={mixerStyles.lanes}>
            {STEMS.map((stem) => (
              <section
                key={stem}
                className={cx(mixerStyles.lane, styles.lane)}
                data-fill="inside"
                aria-label={stemLabel(stem)}
              >
                <div className={cx(mixerStyles.laneHeader, styles.laneHeader)}>
                  <div className={mixerStyles.laneTop}>
                    <span className={cx(mixerStyles.chip, styles.chip)} />
                    <h2 className={cx(mixerStyles.stemName, styles.stemName)}>{stemLabel(stem)}</h2>
                  </div>
                </div>
              </section>
            ))}
          </div>
        </div>
        <aside
          className={cx(mixerStyles.sections, styles.side)}
          aria-label={strings.sections.title}
        >
          <h2 className={styles.sideTitle}>{strings.sections.title}</h2>
          <a className={styles.source} href={session.source_url} target="_blank" rel="noreferrer">
            {strings.session.source}
          </a>
          {failed ? (
            <FailedSide
              session={session}
              onDiscard={() => {
                openDiscard('1', { replace: true });
              }}
            />
          ) : (
            <ActiveSide session={session} mode={mode} />
          )}
        </aside>
      </div>

      {edit !== null && <EditSessionDialog session={session} onClose={closeEdit} />}
      {discard !== null && (
        <DeleteSessionDialog session={session} onClose={closeDiscard} onDeleted={goBack} />
      )}
    </div>
  );
}

function ProgressVisor({ session, mode }: { session: Session; mode: SkeletonMode }) {
  const { job, startsIn } = useActiveJob(session.id);
  const cancel = useCancelJob();
  const t = strings.session.skeleton;
  const preparing = mode === 'preparing';
  const queued = !preparing && (job?.state === 'queued' || (!job && session.state === 'queued'));
  const pct = preparing ? 100 : Math.round(job?.progress ?? session.progress);
  const eta = formatEta(queued ? startsIn : job?.eta_s);
  const position = job?.position ?? null;
  return (
    <>
      <span className={cx(styles.big, queued && styles.queued)}>
        {queued ? (position ? t.queued(position) : t.queuedUnknown) : `${String(pct)}%`}
      </span>
      <span className={styles.eta}>
        {preparing ? t.preparing : eta ? (queued ? t.startsIn(eta) : t.remaining(eta)) : ''}
      </span>
      <ProgressBar
        value={queued ? 0 : pct}
        label={strings.processing.progressLabel}
        className={styles.bar}
      />
      {!preparing && (
        <Button
          variant="danger"
          disabled={!job || cancel.isPending}
          onClick={() => {
            if (job) cancel.mutate(job.id);
          }}
        >
          {t.cancel}
        </Button>
      )}
    </>
  );
}

function FailedVisor({ session }: { session: Session }) {
  const retry = useReprocessSession();
  return (
    <>
      <span className={cx(styles.big, styles.failedTitle)}>{strings.states.failed}</span>
      <p role="alert" className={styles.failedBox}>
        {session.error_message ?? strings.processing.failedFallback}
      </p>
      <Button
        variant="primary"
        icon="refresh"
        disabled={retry.isPending}
        onClick={() => {
          retry.mutate(session.id);
        }}
      >
        {strings.common.retry}
      </Button>
    </>
  );
}

function ActiveStages({ session, mode }: { session: Session; mode: SkeletonMode }) {
  const { job } = useActiveJob(session.id);
  return <JobStages job={job} complete={mode === 'preparing'} />;
}

function FailedStages({ session }: { session: Session }) {
  return <JobStages failedAt={useFailedStage(session.id)} failed />;
}

function ActiveSide({ session, mode }: { session: Session; mode: SkeletonMode }) {
  const { next } = useActiveJob(session.id);
  const t = strings.session.skeleton;
  return (
    <>
      <p className={styles.placeholder}>{t.sectionsLater}</p>
      {mode !== 'preparing' && (
        <p className={styles.hint}>
          {t.hintPc}
          {next ? ` ${t.next(displayName(next.session))}` : ''}
        </p>
      )}
    </>
  );
}

function FailedSide({ session, onDiscard }: { session: Session; onDiscard: () => void }) {
  return (
    <div className={styles.failedActions}>
      {/* Toda falha (download, separação, cancelada): outro vídeo da mesma música (#82). */}
      <ButtonLink variant="secondary" block to={replacePath(session)}>
        {strings.session.skeleton.otherVideo}
      </ButtonLink>
      <Button variant="danger" block onClick={onDiscard}>
        {strings.session.skeleton.discard}
      </Button>
    </div>
  );
}
