import { useState } from 'react';

import type { CloudStatus } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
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
import { useCloud, useCloudBackup, useConnectCloud, useDisconnectCloud } from './hooks';
import { cloudView, deviceLabel, formatTime } from './status';

/**
 * `/nuvem` (ADR 0030, #173): a conta do Google Drive e o backup do banco. Tela cheia no
 * celular e no PC; o ‹ volta para o Sobre.
 */
export function CloudPage() {
  const goBack = useGoBack('/sobre');
  const { data } = useCloud();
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
      <div className={styles.content}>{data ? <CloudBody status={data} /> : <Spinner />}</div>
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
  if (!status.last_error_message) return null;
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
  return (
    <>
      <section className={styles.card} aria-label={strings.cloud.provider}>
        <ProviderRow aside={strings.cloud.summary.connected} />
        <Account status={status} />
        <LastBackup status={status} />
        <ErrorNote status={status} />
        <Button
          variant="secondary"
          size="lg"
          icon="cloud_upload"
          block
          disabled={status.backup_active || backup.isPending}
          onClick={() => {
            backup.mutate();
          }}
        >
          {strings.cloud.backupNow}
        </Button>
      </section>
      <p className={styles.muted}>{strings.cloud.schedule}</p>
      <p className={styles.muted}>{strings.cloud.retention(status.backups_keep)}</p>
      <DisconnectButton />
    </>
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
      <DisconnectButton />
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
      <DisconnectButton />
    </>
  );
}

function DisconnectButton() {
  const disconnect = useDisconnectCloud();
  const [confirming, setConfirming] = useState(false);
  const close = () => {
    setConfirming(false);
  };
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
        title={strings.cloud.disconnectTitle}
        actions={
          <>
            <Button variant="ghost" onClick={close}>
              {strings.common.cancel}
            </Button>
            <Button
              variant="destructive"
              disabled={disconnect.isPending}
              onClick={() => {
                disconnect.mutate(undefined, { onSettled: close });
              }}
            >
              {strings.cloud.disconnect}
            </Button>
          </>
        }
      >
        <p>{strings.cloud.disconnectBody}</p>
      </Dialog>
    </>
  );
}
