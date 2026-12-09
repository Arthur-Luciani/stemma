import { useEffect, useId, useRef, useState } from 'react';
import { Outlet, useNavigate } from 'react-router';

import type { CloudFileIssue, CloudStatus, SessionStorage } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { useBackgroundLibrary } from '../library/background';
import { LibraryPage } from '../library/LibraryPage';
import { formatAgo, formatBytes } from '../../lib/format';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { QrCode } from '../../ui/QrCode';
import { Spinner } from '../../ui/Spinner';
import { useToast } from '../../ui/toastContext';
import styles from './Cloud.module.css';
import {
  useBringAllCloud,
  useCloud,
  useCloudBackup,
  useCloudSync,
  useConnectCloud,
  useDisconnectCloud,
  useSetCloudBudget,
} from './hooks';
import { RestoreOffer } from './RestorePage';
import { StorageMark } from './StorageMark';
import { cloudView, deviceLabel, formatTime } from './status';
import { UsageMeter } from './UsageMeter';
import { useDeeperPanelState } from './panel';
import { driveUsage, usePcUsage } from './usage';

/**
 * A Biblioteca por trás do painel do PC (#190): `/nuvem` e `/nuvem/orcamento` abrem no diálogo
 * do Sobre (`AboutDialog`), sobre a Biblioteca, como o Adicionar (#115). Ela não recebe foco nem
 * clique.
 */
export function CloudBackdrop() {
  const background = useBackgroundLibrary();
  const behind = useRef<HTMLDivElement>(null);
  useEffect(() => {
    behind.current?.setAttribute('inert', '');
  }, []);
  return (
    <div ref={behind} aria-hidden="true">
      <LibraryPage background={background} />
    </div>
  );
}

/**
 * A rota `nuvem` (e `nuvem/orcamento`): no PC só a Biblioteca ao fundo, montada uma vez para as
 * duas telas; o painel é o `AboutDialog`. No celular, a tela cheia de cada filha.
 */
export function CloudLayout() {
  const isDesktop = useIsDesktop();
  return isDesktop ? <CloudBackdrop /> : <Outlet />;
}

/** O conteúdo de `/nuvem`, igual na tela cheia do celular e no painel do PC. */
export function CloudContent() {
  const { data } = useCloud();
  return data ? <CloudBody status={data} /> : <Spinner />;
}

/**
 * `/nuvem` (ADR 0030, #173): a conta do Google Drive e o backup do banco, em tela cheia no
 * celular (no PC o `CloudLayout` abre o painel do Sobre). O ‹ volta para o Sobre.
 */
export function CloudPage() {
  const goBack = useGoBack('/sobre');
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.about.title}
          onClick={goBack}
        />
        <h1 className={styles.title}>{strings.cloud.title}</h1>
      </header>
      <div className={styles.content}>
        <CloudContent />
      </div>
    </div>
  );
}

function CloudBody({ status }: { status: CloudStatus }) {
  const view = cloudView(status);
  switch (view) {
    case 'unavailable':
      return (
        <section className={styles.card} aria-label={strings.cloud.unavailable}>
          <ProviderRow />
          <p className={styles.strong}>{strings.cloud.unavailable}</p>
          <p className={styles.muted}>{strings.cloud.unavailableHint}</p>
        </section>
      );
    case 'disconnected':
      return <Disconnected status={status} />;
    case 'connecting':
      return <Connecting status={status} />;
    case 'connected':
      return <Connected status={status} />;
    case 'needs_reauth':
      return <NeedsReauth status={status} />;
    case 'paused':
      return <Paused status={status} />;
  }
}

function ProviderRow({ aside }: { aside?: string }) {
  return (
    <div className={styles.provider}>
      <Icon name="cloud" size={22} />
      <span className={styles.providerName}>{strings.cloud.provider}</span>
      {aside && <span className={styles.aside}>{aside}</span>}
    </div>
  );
}

function ErrorNote({ status }: { status: CloudStatus }) {
  // O Drive cheio aparece nas Músicas na nuvem, com o que fazer.
  if (!status.last_error_message || status.library.uploads_paused) return null;
  return (
    <div className={styles.bad} role="alert">
      <Icon name="error" size={20} />
      <p>{status.last_error_message}</p>
    </div>
  );
}

function Disconnected({ status }: { status: CloudStatus }) {
  const connect = useConnectCloud();
  return (
    <section className={cx(styles.card, styles.framed)} aria-label={strings.cloud.provider}>
      <ProviderRow aside={strings.cloud.summary.disconnected} />
      <p className={styles.text}>{strings.cloud.intro}</p>
      <ErrorNote status={status} />
      <Button
        variant="primary"
        size="lg"
        block
        disabled={connect.isPending}
        onClick={() => {
          connect.mutate();
        }}
      >
        {strings.cloud.connect}
      </Button>
    </section>
  );
}

function Connecting({ status }: { status: CloudStatus }) {
  const disconnect = useDisconnectCloud();
  const toast = useToast();
  const url = status.verification_url ?? 'https://www.google.com/device';
  const label = deviceLabel(url);
  const code = status.user_code ?? '';
  // Só existe em contexto seguro (o HTTPS do Tailscale, localhost).
  const canCopy = 'clipboard' in navigator;
  return (
    <section className={cx(styles.card, styles.framed)} aria-label={strings.cloud.provider}>
      <ProviderRow aside={strings.cloud.summary.connecting} />
      <p className={styles.text}>
        {strings.cloud.stepOpen}{' '}
        <a
          className={styles.link}
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={strings.cloud.deviceLink(label)}
        >
          {label}
        </a>{' '}
        {strings.cloud.stepCode}
      </p>
      <div className={styles.codeRow}>
        <output className={styles.code} aria-label={strings.cloud.code}>
          {code}
        </output>
        {canCopy && (
          <Button
            variant="secondary"
            icon="content_copy"
            iconOnly
            label={strings.cloud.copy}
            onClick={() => {
              void navigator.clipboard.writeText(code).then(() => {
                toast.show({ tone: 'good', message: strings.cloud.copied });
              });
            }}
          />
        )}
      </div>
      <div className={styles.qrRow}>
        <QrCode value={url} label={strings.cloud.qrLabel(label)} className={styles.qr} />
        <p className={styles.muted}>{strings.cloud.qrHint}</p>
      </div>
      <p className={styles.waiting} role="status">
        <Spinner size={18} />
        <span>
          {strings.cloud.waiting}
          {status.code_expires_at && (
            <>
              {' '}
              <span className={styles.mutedInline}>
                {strings.cloud.expiresAt(formatTime(status.code_expires_at))}
              </span>
            </>
          )}
        </span>
      </p>
      <Button
        variant="ghost"
        disabled={disconnect.isPending}
        onClick={() => {
          disconnect.mutate();
        }}
      >
        {strings.common.cancel}
      </Button>
    </section>
  );
}

function Account({ status }: { status: CloudStatus }) {
  return (
    <div className={styles.account}>
      <span className={styles.muted}>{strings.cloud.connectedAs}</span>
      <span className={styles.email}>{status.account_email ?? strings.cloud.provider}</span>
      {status.account_name && <span className={styles.muted}>{status.account_name}</span>}
    </div>
  );
}

function LastBackup({ status }: { status: CloudStatus }) {
  const when = status.last_backup_at ? formatAgo(status.last_backup_at) : strings.cloud.noBackup;
  return (
    <dl className={styles.facts}>
      <div className={styles.fact}>
        <dt>{strings.cloud.lastBackup}</dt>
        <dd>
          {status.backup_active ? (
            <span className={styles.running}>
              <Spinner size={18} />
              {strings.cloud.backingUp}
            </span>
          ) : (
            <>
              {when}
              {status.last_backup_size !== null && (
                <span className={styles.mutedInline}>
                  {' '}
                  · {formatBytes(status.last_backup_size)}
                </span>
              )}
            </>
          )}
        </dd>
      </div>
    </dl>
  );
}

function Connected({ status }: { status: CloudStatus }) {
  const backup = useCloudBackup();
  const busy = status.backup_active || backup.isPending;
  return (
    <>
      {/* Com a biblioteca vazia e uma cópia no Drive (outro PC): restaurar vem primeiro (#176). */}
      <RestoreOffer />
      <section className={styles.card} aria-label={strings.cloud.provider}>
        <ProviderRow aside={strings.cloud.summary.connected} />
        <Account status={status} />
        <LastBackup status={status} />
        <ErrorNote status={status} />
        <Button
          variant="secondary"
          size="lg"
          icon={busy ? 'sync' : 'cloud_upload'}
          busy={busy}
          block
          disabled={busy}
          onClick={() => {
            backup.mutate();
          }}
        >
          {strings.cloud.backupNow}
        </Button>
      </section>
      <p className={styles.muted}>{strings.cloud.schedule}</p>
      <p className={styles.muted}>{strings.cloud.retention(status.backups_keep)}</p>
      <MusicLibrary status={status} />
      <LocalBudget status={status} />
      <DisconnectButton status={status} />
    </>
  );
}

const LEGEND: SessionStorage[] = ['local', 'uploading', 'downloading', 'local_only', 'cloud_only'];

function fileLabel(issue: CloudFileIssue): string {
  const names = strings.cloud.library.file;
  switch (issue.kind) {
    case 'stem':
      return names.stem(stemName(issue.name));
    case 'peaks':
      // O nome da onda na API; para a pessoa é só "Onda".
      return names.wave(stemName(issue.name));
    default:
      return names[issue.kind];
  }
}

function stemName(name: string): string {
  return name in strings.stems ? strings.stems[name as keyof typeof strings.stems] : name;
}

/** As músicas na nuvem (#174): quanto ocupa, quantas faltam, Drive cheio e o que deu errado. */
function MusicLibrary({ status }: { status: CloudStatus }) {
  const sync = useCloudSync();
  const t = strings.cloud.library;
  const lib = status.library;
  const queue = lib.pending_sessions > 0;
  const drive = driveUsage(lib);
  return (
    <section className={styles.card} aria-labelledby="cloud-library">
      <h2 id="cloud-library" className={styles.sectionTitle}>
        {t.title}
      </h2>
      <p className={styles.text}>{t.intro}</p>
      {lib.uploads_paused && (
        <div className={styles.warnBox} role="alert">
          <Icon name="cloud_off" size={20} />
          <div>
            <p className={styles.strong}>{t.full}</p>
            <p>{t.fullHint}</p>
          </div>
        </div>
      )}
      {drive && (
        <UsageMeter label={t.driveBar} caption={drive.caption} pct={drive.pct} tone={drive.tone} />
      )}
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>{t.used}</dt>
          <dd>{t.usedValue(formatBytes(lib.cloud_bytes), lib.cloud_files)}</dd>
        </div>
        {lib.drive_usage_bytes !== null && !drive && (
          <div className={styles.fact}>
            <dt>{t.drive}</dt>
            <dd>
              {t.driveValue(
                formatBytes(lib.drive_usage_bytes),
                lib.drive_limit_bytes === null ? null : formatBytes(lib.drive_limit_bytes),
              )}
            </dd>
          </div>
        )}
        <div className={styles.fact}>
          <dt>{t.queue}</dt>
          <dd>
            {queue ? (
              <>
                {!lib.uploads_paused && (
                  <StorageMark storage="uploading" variant="icon" className={styles.inlineMark} />
                )}
                {t.queueValue(lib.pending_sessions)}
                {lib.pending_files > 0 && (
                  <span className={styles.mutedInline}>
                    {' '}
                    · {t.queueFiles(lib.pending_files, formatBytes(lib.pending_bytes))}
                  </span>
                )}
              </>
            ) : (
              t.queueEmpty
            )}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{t.lastCheck}</dt>
          <dd>{lib.last_reconcile_at ? formatAgo(lib.last_reconcile_at) : t.neverChecked}</dd>
        </div>
      </dl>
      {lib.trash_pending > 0 && <p className={styles.muted}>{t.trash(lib.trash_pending)}</p>}
      {lib.issues.length > 0 && (
        <div className={styles.issues}>
          <h3 className={styles.issuesTitle}>{t.issues}</h3>
          <ul className={styles.issueList}>
            {lib.issues.map((issue) => (
              <li key={`${issue.session_id}-${issue.kind}-${issue.name}`} className={styles.issue}>
                <Icon name="error" size={20} />
                <div>
                  <p className={styles.strong}>
                    {issue.title} · {issue.artist}{' '}
                    <span className={styles.mutedInline}>{issue.session_code}</span>
                  </p>
                  <p>
                    {fileLabel(issue)}: {issue.message}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {lib.issues_total > lib.issues.length && (
            <p className={styles.muted}>{t.issuesMore(lib.issues_total - lib.issues.length)}</p>
          )}
        </div>
      )}
      <Button
        variant="secondary"
        size="lg"
        icon={lib.uploads_paused ? 'refresh' : 'sync'}
        busy={sync.isPending}
        block
        disabled={sync.isPending}
        onClick={() => {
          sync.mutate();
        }}
      >
        {lib.uploads_paused ? t.retry : t.sync}
      </Button>
      <MarkLegend />
    </section>
  );
}

/** O que cada ícone de música quer dizer: recolhida por padrão, em grade (#190). */
function MarkLegend() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={styles.legend}>
      <button
        type="button"
        className={styles.legendToggle}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        <Icon name="help" size={20} />
        <span>{strings.cloud.legend.toggle}</span>
        <Icon name={open ? 'expand_less' : 'expand_more'} size={20} />
      </button>
      <div id={id} className={styles.legendBody} data-open={open} hidden={!open}>
        <dl className={styles.legendGrid}>
          {LEGEND.map((storage) => (
            <div key={storage} className={styles.legendRow}>
              <dt>
                <StorageMark storage={storage} animate={false} />
              </dt>
              <dd>{strings.cloud.legend.hint[storage]}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function NeedsReauth({ status }: { status: CloudStatus }) {
  const connect = useConnectCloud();
  return (
    <>
      <section className={cx(styles.card, styles.framed)} aria-label={strings.cloud.provider}>
        <ProviderRow aside={strings.cloud.summary.needs_reauth} />
        {status.account_email && <Account status={status} />}
        <div className={styles.warnBox} role="alert">
          <Icon name="warning" size={20} />
          <div>
            <p className={styles.strong}>{strings.cloud.needsReauth}</p>
            <p>{strings.cloud.needsReauthHint}</p>
          </div>
        </div>
        <LastBackup status={status} />
        <Button
          variant="primary"
          size="lg"
          block
          disabled={connect.isPending}
          onClick={() => {
            connect.mutate();
          }}
        >
          {strings.cloud.connectAgain}
        </Button>
      </section>
      <DisconnectButton status={status} />
    </>
  );
}

function Paused({ status }: { status: CloudStatus }) {
  return (
    <>
      <section className={styles.card} aria-label={strings.cloud.provider}>
        <ProviderRow aside={strings.cloud.summary.paused} />
        {status.account_email && <Account status={status} />}
        <div className={styles.warnBox} role="alert">
          <Icon name="pause_circle" size={20} />
          <div>
            <p className={styles.strong}>{strings.cloud.paused}</p>
            {status.last_error_message && <p>{status.last_error_message}</p>}
          </div>
        </div>
        <LastBackup status={status} />
      </section>
      <DisconnectButton status={status} />
    </>
  );
}

/** O espaço das músicas no PC (#175): quanto usa do limite, o que só está na nuvem e o ajuste. */
function LocalBudget({ status }: { status: CloudStatus }) {
  const t = strings.cloud.budget;
  const lib = status.library;
  const { pct, over, caption, ready } = usePcUsage(lib);
  const deeper = useDeeperPanelState();
  const resume = useSetCloudBudget();
  const navigate = useNavigate();
  return (
    <section className={styles.card} aria-labelledby="cloud-budget">
      <h2 id="cloud-budget" className={styles.sectionTitle}>
        {t.title}
      </h2>
      <p className={styles.text}>{t.intro}</p>
      <UsageMeter
        label={t.usage}
        caption={caption}
        ready={ready}
        pct={pct}
        tone={over ? 'warn' : 'accent'}
      />
      {over && <p className={styles.muted}>{t.over}</p>}
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>{t.cloudOnly}</dt>
          <dd>{t.cloudOnlyValue(lib.cloud_only_sessions, formatBytes(lib.cloud_only_bytes))}</dd>
        </div>
      </dl>
      {lib.fetching_sessions > 0 && (
        <p className={styles.running} role="status">
          <StorageMark storage="downloading" variant="icon" />
          {t.fetching(lib.fetching_sessions)}
        </p>
      )}
      {lib.budget_suspended && (
        <div className={styles.warnBox} role="status">
          <Icon name="pause_circle" size={20} />
          <div>
            <p className={styles.strong}>{t.suspended}</p>
            <Button
              variant="secondary"
              size="sm"
              disabled={resume.isPending}
              onClick={() => {
                resume.mutate(lib.budget_bytes);
              }}
            >
              {t.resume}
            </Button>
          </div>
        </div>
      )}
      <Button
        variant="secondary"
        size="lg"
        icon="tune"
        block
        onClick={() => {
          void navigate('/nuvem/orcamento', { state: deeper });
        }}
      >
        {t.change}
      </Button>
    </section>
  );
}

function DisconnectButton({ status }: { status: CloudStatus }) {
  const disconnect = useDisconnectCloud();
  const bring = useBringAllCloud();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const close = () => {
    setConfirming(false);
  };
  // Regra 7 do ADR: com música só na nuvem não dá para desconectar; antes, traz tudo para o PC.
  const remote = status.library.cloud_only_sessions;
  const t = strings.cloud.remoteOnly;
  const fetching = status.library.fetching_sessions > 0;
  return (
    <>
      <Button
        variant="danger"
        className={styles.disconnect}
        onClick={() => {
          setConfirming(true);
        }}
      >
        {strings.cloud.disconnect}
      </Button>
      <Dialog
        open={confirming}
        onClose={close}
        title={remote > 0 ? t.title : strings.cloud.disconnectTitle}
        actions={
          <>
            <Button variant="ghost" onClick={close}>
              {strings.common.cancel}
            </Button>
            {remote > 0 ? (
              <Button
                variant="primary"
                disabled={bring.isPending || fetching}
                onClick={() => {
                  bring.mutate({
                    onSuccess: () => {
                      toast.show({ tone: 'good', message: t.brought });
                    },
                    onSettled: close,
                  });
                }}
              >
                {t.bring}
              </Button>
            ) : (
              <Button
                variant="destructive"
                disabled={disconnect.isPending}
                onClick={() => {
                  disconnect.mutate(undefined, { onSettled: close });
                }}
              >
                {strings.cloud.disconnect}
              </Button>
            )}
          </>
        }
      >
        <p>
          {remote > 0
            ? t.body(remote, formatBytes(status.library.cloud_only_bytes))
            : strings.cloud.disconnectBody}
        </p>
        {remote > 0 && fetching && <p role="status">{t.bringing}</p>}
      </Dialog>
    </>
  );
}
