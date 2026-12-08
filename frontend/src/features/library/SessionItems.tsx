import { Link } from 'react-router';

import type { Session } from '../../api/types';
import { formatDuration, formatShortDate } from '../../lib/format';
import { sessionPath } from '../../lib/session';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cascadeItem, cascadeStyle } from '../../ui/cascade';
import { cx } from '../../ui/cx';
import { StatusChip } from '../../ui/StatusChip';
import { useShowStorage } from '../cloud/storage';
import { StorageMark } from '../cloud/StorageMark';
import { useDoorLink } from '../door/useDoorLink';
import { SessionCover } from '../session/SessionCover';
import type { SessionAct } from './actions';
import { PrimaryAction, SessionMenu } from './SessionActions';
import styles from './SessionItems.module.css';

interface ItemProps {
  session: Session;
  position?: number;
  /** Posição na página, para a cascata de entrada (#68). */
  index?: number;
  open: (act: SessionAct, session: Session) => void;
}

/**
 * Linha da tabela do PC (#114, painel): capa · Música (título e artista) · Código · Estado ·
 * Duração · Criada · ação principal + ⋯. A música da barrinha aparece como "Tocando". Clicar no
 * artista filtra por ele (#78).
 */
export function SessionRow({
  session,
  position,
  index = 0,
  playing = false,
  open,
  onArtist,
  showOrder,
}: ItemProps & {
  playing?: boolean;
  onArtist?: (artist: string) => void;
  /** Nº na ordem do show, dentro de um repertório (#77); `undefined` fora dele (sem coluna). */
  showOrder?: number | null;
}) {
  const doorLink = useDoorLink(session);
  const showStorage = useShowStorage() && session.state === 'ready';
  return (
    <tr className={cx(styles.row, cascadeItem)} style={cascadeStyle(index)} data-door-row>
      {showOrder !== undefined && <td className={styles.order}>{showOrder ?? ''}</td>}
      <td className={styles.coverCell}>
        <SessionCover session={session} size={44} />
      </td>
      <td className={styles.song}>
        <Link to={sessionPath(session.id)} viewTransition className={styles.songLink} {...doorLink}>
          <span className={styles.songTitle}>{session.title}</span>
        </Link>
        {onArtist && session.artist ? (
          <button
            type="button"
            className={styles.artistButton}
            aria-label={strings.library.filterByArtist(session.artist)}
            onClick={() => {
              onArtist(session.artist);
            }}
          >
            {session.artist}
          </button>
        ) : (
          <span className={styles.songArtist}>{session.artist}</span>
        )}
      </td>
      <td className={styles.code}>{session.code}</td>
      <td className={styles.state}>
        <StatusChip
          state={session.state}
          progress={session.progress}
          position={position}
          playing={playing}
          size="sm"
        />
        {showStorage && <StorageMark storage={session.storage} className={styles.storage} />}
      </td>
      <td className={styles.mono}>{formatDuration(session.duration_s)}</td>
      <td className={styles.date}>{formatShortDate(session.created_at)}</td>
      <td>
        <div className={styles.actions}>
          <PrimaryAction session={session} />
          <SessionMenu session={session} open={open} />
        </div>
      </td>
    </tr>
  );
}

/** Linha do celular: capa, título, artista · código · data, estado (se não pronta) e ⋯. */
export function SessionCard({ session, position, index = 0, open }: ItemProps) {
  const doorLink = useDoorLink(session);
  const showStorage = useShowStorage() && session.state === 'ready';
  return (
    <li className={cx(styles.card, cascadeItem)} style={cascadeStyle(index)} data-door-row>
      <Link to={sessionPath(session.id)} viewTransition className={styles.cardLink} {...doorLink}>
        <SessionCover session={session} size={44} className={styles.cardCover} />
        <span className={styles.cardText}>
          <span className={styles.cardTitle}>{session.title}</span>
          <span className={styles.cardMeta}>
            {showStorage && (
              <StorageMark
                storage={session.storage}
                variant="icon"
                className={styles.cardStorage}
              />
            )}
            {session.artist} ·{' '}
            <span className={styles.cardMono}>
              {session.code} · {formatShortDate(session.created_at)}
            </span>
          </span>
          {session.state !== 'ready' && (
            <StatusChip
              state={session.state}
              progress={session.progress}
              position={position}
              size="sm"
            />
          )}
        </span>
      </Link>
      <Button
        variant="ghost"
        icon="more_vert"
        iconOnly
        label={`${strings.common.more}: ${session.title}`}
        aria-haspopup="dialog"
        onClick={() => {
          open('menu', session);
        }}
      />
    </li>
  );
}
