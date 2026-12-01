import type { Session } from '../../api/types';
import { formatDuration, formatShortDate } from '../../lib/format';
import { strings } from '../../strings';
import { useGoBack } from '../../app/useGoBack';
import { Button } from '../../ui/Button';
import { StatusChip } from '../../ui/StatusChip';
import styles from './SessionHeader.module.css';
import { SessionCover } from './SessionCover';

/**
 * "Voltar para a biblioteca", acima do cabeçalho (fora do cartão com moldura). Volta no
 * histórico, como o back do Android (ADR 0020); aberta direto, troca a entrada pela Biblioteca.
 */
export function SessionBack() {
  const goBack = useGoBack('/');
  return (
    <Button variant="ghost" size="sm" icon="arrow_back" className={styles.back} onClick={goBack}>
      {strings.session.back}
    </Button>
  );
}

/** Cabeçalho igual ao do mixer: capa em LED, título em negrito itálico; artista · ST-### · duração · data. */
export function SessionHeader({
  session,
  position,
  showChip = true,
  showBack = true,
}: {
  session: Session;
  position?: number | null;
  showChip?: boolean;
  showBack?: boolean;
}) {
  return (
    <div className={styles.header}>
      {showBack && <SessionBack />}
      <div className={styles.row}>
        <SessionCover session={session} size={44} className={styles.cover} />
        <div className={styles.text}>
          <h1 className={styles.title}>{session.title}</h1>
          <div className={styles.meta}>
            {session.artist} ·{' '}
            <span className={styles.mono}>
              {[
                session.code,
                formatDuration(session.duration_s),
                formatShortDate(session.created_at),
              ].join(' · ')}
            </span>
          </div>
        </div>
        {showChip && (
          <StatusChip state={session.state} progress={session.progress} position={position} />
        )}
      </div>
    </div>
  );
}
