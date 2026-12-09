import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';

import { getHealth } from '../../api/endpoints';
import type { CloudRestore } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { formatStampDate } from '../../lib/format';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { ProgressBar } from '../../ui/ProgressBar';
import { Spinner } from '../../ui/Spinner';
import styles from './Cloud.module.css';
import { useCloud, useCloudRestore, useDismissRestoreError, useStartCloudRestore } from './hooks';
import { useDeeperPanelState } from './panel';
import {
  finishingPct,
  isRestoreRunning,
  restorePhase,
  type RestorePhase,
  type RestoreSeen,
} from './restore';

/** Quanto esperar o serviço voltar antes de sugerir abrir o Stemma à mão (modo dev, sem WinSW). */
const SLOW_RESTART_MS = 90_000;
/** De quanto em quanto tempo perguntar ao `/health` se o serviço voltou. */
const HEALTH_POLL_MS = 1_500;

/**
 * `/nuvem/restaurar` (ADR 0030, seção 8; #176): trazer a biblioteca do Google Drive para um PC
 * novo. Tela cheia no celular; no PC é uma troca de tela dentro do painel (`AboutDialog`).
 */
export function RestorePage() {
  const goBack = useGoBack('/nuvem');
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.cloud.title}
          onClick={goBack}
        />
        <h1 className={styles.title}>{strings.cloud.restore.title}</h1>
      </header>
      <div className={styles.content}>
        <RestoreContent />
      </div>
    </div>
  );
}

/**
 * Assim que o serviço volta (o `/health` responde), refaz tudo o que a tela mostra: o que o
 * reinício trocou (banco, músicas) não pode ficar com o que o app tinha antes.
 */
function useReconnect(waiting: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    const timer = setInterval(() => {
      getHealth().then(
        () => {
          if (!stopped) void client.invalidateQueries();
        },
        () => undefined,
      );
    }, HEALTH_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [waiting, client]);
}

/** O conteúdo de `/nuvem/restaurar`, igual na tela cheia do celular e no painel do PC. */
export function RestoreContent() {
  const [seen, setSeen] = useState<RestoreSeen>('none');
  const restore = useCloudRestore({ active: seen === 'running' });
  const offline = restore.isError;
  const phase = restorePhase({ restore: restore.data, offline, seen });

  // O que já aconteceu aqui: fica de um render para o outro, porque o servidor reinicia e some.
  if (seen === 'none' && !offline && isRestoreRunning(phase)) setSeen('running');
  if (seen === 'running' && phase === 'done') setSeen('done');
  useReconnect(phase === 'restarting');

  return (
    <div className={styles.restore} data-phase={phase} aria-live="polite">
      <RestoreBody
        phase={phase}
        restore={restore.data}
        onStarted={() => {
          setSeen('running');
        }}
      />
    </div>
  );
}

function RestoreBody({
  phase,
  restore,
  onStarted,
}: {
  phase: RestorePhase;
  restore: CloudRestore | undefined;
  onStarted: () => void;
}) {
  switch (phase) {
    case 'loading':
      return <Spinner />;
    case 'offer':
      return <Offer restore={restore} onStarted={onStarted} />;
    case 'needs_update':
      return <NeedsUpdate />;
    case 'downloading':
    case 'restarting':
    case 'finishing':
      return <Progress phase={phase} restore={restore} />;
    case 'done':
      return <Done restore={restore} />;
    case 'failed':
      return <Failed restore={restore} onStarted={onStarted} />;
    case 'nothing':
      return <Nothing />;
  }
}

function BackupFacts({ restore }: { restore: CloudRestore | undefined }) {
  const t = strings.cloud.restore;
  if (!restore || (restore.backup_at === null && restore.sessions === null)) return null;
  return (
    <dl className={styles.facts}>
      {restore.backup_at && (
        <div className={styles.fact}>
          <dt>{t.backupAt}</dt>
          <dd>{formatStampDate(restore.backup_at)}</dd>
        </div>
      )}
      {restore.sessions !== null && (
        <div className={styles.fact}>
          <dt>{t.songs}</dt>
          <dd>{t.songsValue(restore.sessions)}</dd>
        </div>
      )}
    </dl>
  );
}

function Offer({
  restore,
  onStarted,
}: {
  restore: CloudRestore | undefined;
  onStarted: () => void;
}) {
  const t = strings.cloud.restore;
  const start = useStartCloudRestore();
  return (
    <section className={cx(styles.card, styles.framed)} aria-label={t.title}>
      <p className={styles.strong}>{t.offerTitle}</p>
      <BackupFacts restore={restore} />
      <p className={styles.text}>{t.intro}</p>
      <p className={styles.muted}>{t.restartNote}</p>
      <p className={styles.muted}>{t.otherPc}</p>
      <Button
        variant="primary"
        size="lg"
        block
        busy={start.isPending}
        disabled={start.isPending}
        onClick={() => {
          start.mutate(undefined, { onSuccess: onStarted });
        }}
      >
        {t.start}
      </Button>
    </section>
  );
}

function NeedsUpdate() {
  const t = strings.cloud.restore;
  return (
    <section className={styles.card} aria-label={t.title}>
      <div className={styles.warnBox} role="alert">
        <Icon name="warning" size={20} />
        <div>
          <p className={styles.strong}>{t.needsUpdateTitle}</p>
          <p>{t.needsUpdateHint}</p>
        </div>
      </div>
    </section>
  );
}

const STEPS = ['downloading', 'restarting', 'finishing'] as const;

function Progress({
  phase,
  restore,
}: {
  phase: 'downloading' | 'restarting' | 'finishing';
  restore: CloudRestore | undefined;
}) {
  const t = strings.cloud.restore;
  const current = STEPS.indexOf(phase);
  return (
    <section className={cx(styles.card, styles.framed)} aria-label={t.title}>
      <ol className={styles.steps} aria-label={t.progressLabel}>
        {STEPS.map((step, index) => (
          <li
            key={step}
            className={styles.step}
            data-state={index < current ? 'done' : index === current ? 'current' : 'todo'}
            aria-current={index === current ? 'step' : undefined}
          >
            <span className={styles.stepMark} aria-hidden="true">
              {index < current ? (
                <Icon name="check" size={18} />
              ) : index === current ? (
                <Spinner size={18} />
              ) : null}
            </span>
            <span>{t.steps[step]}</span>
          </li>
        ))}
      </ol>
      {phase === 'downloading' && (
        <>
          <ProgressBar
            value={restore?.progress ?? 0}
            tone="accent"
            label={t.steps.downloading}
            grow
          />
          <p className={styles.muted}>{t.downloadingHint}</p>
        </>
      )}
      {phase === 'restarting' && <Restarting />}
      {phase === 'finishing' && (
        <>
          <ProgressBar value={finishingPct(restore)} tone="accent" label={t.steps.finishing} grow />
          <p className={styles.muted}>
            {restore && restore.files_total > 0
              ? t.finishingValue(restore.files_done, restore.files_total)
              : t.finishingHint}
          </p>
          <p className={styles.muted}>{t.finishingHint}</p>
        </>
      )}
    </section>
  );
}

/** Esperando o serviço voltar: pontos que pulsam e, se demorar, a dica de abrir o Stemma à mão. */
function Restarting() {
  const t = strings.cloud.restore;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSlow(true);
    }, SLOW_RESTART_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return (
    <>
      <span className={styles.dots} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <p className={styles.muted} role="status">
        {t.restartingHint}
      </p>
      {slow && <p className={styles.muted}>{t.restartingSlow}</p>}
    </>
  );
}

function Done({ restore }: { restore: CloudRestore | undefined }) {
  const t = strings.cloud.restore;
  const navigate = useNavigate();
  const sessions = useRestoredCount(restore);
  return (
    <section className={cx(styles.card, styles.framed)} aria-label={t.title}>
      <p className={cx(styles.strong, styles.doneTitle)}>
        <Icon name="check_circle" size={22} />
        {t.steps.done}
      </p>
      <p className={styles.text}>{t.doneBody(sessions)}</p>
      <Button
        variant="primary"
        size="lg"
        block
        onClick={() => {
          void navigate('/', { replace: true });
        }}
      >
        {t.library}
      </Button>
    </section>
  );
}

/** Quantas músicas voltaram: o que o servidor disse por último, ou nada (a tela não inventa). */
function useRestoredCount(restore: CloudRestore | undefined): number | null {
  return restore?.sessions ?? null;
}

function Failed({
  restore,
  onStarted,
}: {
  restore: CloudRestore | undefined;
  onStarted: () => void;
}) {
  const t = strings.cloud.restore;
  const dismiss = useDismissRestoreError();
  const start = useStartCloudRestore();
  const { data: cloud } = useCloud();
  const canRetry = cloud?.state === 'connected';
  return (
    <section className={styles.card} aria-label={t.title}>
      <div className={styles.bad} role="alert">
        <Icon name="error" size={20} />
        <div>
          <p className={styles.strong}>{t.failedTitle}</p>
          <p>{restore?.error_message ?? t.failedFallback}</p>
        </div>
      </div>
      {canRetry && (
        <Button
          variant="primary"
          size="lg"
          block
          busy={start.isPending}
          disabled={start.isPending}
          onClick={() => {
            start.mutate(undefined, { onSuccess: onStarted });
          }}
        >
          {t.retry}
        </Button>
      )}
      <Button
        variant="ghost"
        disabled={dismiss.isPending}
        onClick={() => {
          dismiss.mutate();
        }}
      >
        {t.dismiss}
      </Button>
    </section>
  );
}

function Nothing() {
  const t = strings.cloud.restore;
  const goBack = useGoBack('/nuvem');
  return (
    <section className={styles.card} aria-label={t.title}>
      <p className={styles.strong}>{t.nothing}</p>
      <p className={styles.muted}>{t.nothingHint}</p>
      <Button variant="secondary" onClick={goBack}>
        {t.back}
      </Button>
    </section>
  );
}

/**
 * O cartão de `/nuvem` (#176): oferece restaurar quando o Drive tem uma cópia e este PC está
 * vazio, e leva ao andamento enquanto ela roda. Fora desses casos não aparece.
 */
export function RestoreOffer() {
  const t = strings.cloud.restore;
  const { data } = useCloudRestore();
  const navigate = useNavigate();
  const deeper = useDeeperPanelState();
  if (!data || data.state === 'none') return null;
  const open = () => {
    void navigate('/nuvem/restaurar', { state: deeper });
  };
  if (data.state === 'needs_update') {
    return (
      <section className={styles.card} aria-label={t.title}>
        <div className={styles.warnBox} role="status">
          <Icon name="warning" size={20} />
          <div>
            <p className={styles.strong}>{t.needsUpdateTitle}</p>
            <p>{t.needsUpdateHint}</p>
          </div>
        </div>
      </section>
    );
  }
  const busy = data.state === 'downloading' || data.state === 'finishing';
  return (
    <section className={cx(styles.card, styles.framed)} aria-label={t.title}>
      <p className={styles.strong}>{data.state === 'failed' ? t.failedTitle : t.offerTitle}</p>
      {data.state === 'failed' ? (
        <p>{data.error_message ?? t.failedFallback}</p>
      ) : (
        <>
          <BackupFacts restore={data} />
          {!busy && <p className={styles.muted}>{t.offerHint}</p>}
        </>
      )}
      <Button
        variant="primary"
        size="lg"
        icon={busy ? 'sync' : 'cloud_download'}
        busy={busy}
        block
        onClick={open}
      >
        {busy ? t.openBusy : t.open}
      </Button>
    </section>
  );
}
