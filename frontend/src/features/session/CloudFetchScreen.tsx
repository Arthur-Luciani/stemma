import { useNavigate } from 'react-router';

import { isApiError } from '../../api/client';
import type { Session } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { errorMessage } from '../../app/useErrorToast';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { ProgressBar } from '../../ui/ProgressBar';
import { Spinner } from '../../ui/Spinner';
import { useIsDesktop } from '../../ui/useMediaQuery';
import styles from './MixerLoading.module.css';
import { SessionCover } from './SessionCover';

interface Props {
  session: Session;
  /** Pedido de abrir em andamento. */
  opening: boolean;
  /** Erro do último pedido de abrir (409 `cloud_not_connected`, falha de rede). */
  error: unknown;
  onRetry: () => void;
}

/**
 * A música pronta que estava só na nuvem (#175, ADR 0030): o `cloud_fetch` baixa o original e os
 * stems e o mixer abre sozinho quando a cópia local fica pronta. Mostra o andamento do download.
 */
export function CloudFetchScreen({ session, opening, error, onRetry }: Props) {
  const goBack = useGoBack('/');
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const t = strings.session.cloudFetch;
  const downloading = session.storage === 'downloading';
  const progress = session.fetch_progress;
  const pct = progress === null ? null : Math.round(progress);
  const notConnected = isApiError(error, 'cloud_not_connected');
  const failed = !!error && !notConnected;
  const stalled = !downloading && !opening && !error;
  return (
    <div className={styles.loading}>
      <div className={styles.head}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.mixer.back}
          onClick={goBack}
        />
        <SessionCover session={session} size={isDesktop ? 72 : 44} doorTarget />
        <div className={styles.names}>
          <h1 className={styles.title}>{session.title}</h1>
          <p className={styles.meta}>
            {session.artist} · <span className={styles.mono}>{session.code}</span>
          </p>
        </div>
      </div>
      <div className={styles.fetch}>
        <h2 className={styles.fetchTitle}>{t.title}</h2>
        <p className={styles.fetchBody}>
          {notConnected ? t.notConnected : stalled ? t.stalled : t.body}
        </p>
        {failed && (
          <p className={styles.fetchBody} role="alert">
            {t.failed} {errorMessage(error)}
          </p>
        )}
        {downloading && (
          <div className={styles.fetchProgress} role="status">
            {pct === null ? (
              <p className={styles.wait}>
                <Spinner />
                {t.waiting}
              </p>
            ) : (
              <>
                <ProgressBar value={pct} tone="accent" size="lg" label={t.progress(pct)} />
                <p className={styles.fetchBody}>{t.progress(pct)}</p>
              </>
            )}
          </div>
        )}
        {opening && !downloading && (
          <p className={styles.wait} role="status">
            <Spinner />
            {t.waiting}
          </p>
        )}
        {notConnected && (
          <Button
            variant="primary"
            onClick={() => {
              void navigate('/nuvem');
            }}
          >
            {t.openCloud}
          </Button>
        )}
        {(failed || stalled) && (
          <Button variant="primary" onClick={onRetry}>
            {t.retry}
          </Button>
        )}
      </div>
    </div>
  );
}
