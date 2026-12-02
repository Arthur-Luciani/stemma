import type { Session } from '../../api/types';
import { coverProps } from '../../lib/session';
import { cx } from '../../ui/cx';
import { LedCover } from '../../ui/LedCover';
import target from '../door/DoorTarget.module.css';

/** Capa em LED da sessão: cor ou cinza pelo estado, acendendo com a separação. */
export function SessionCover({
  session,
  size,
  className,
  doorTarget = false,
}: {
  session: Pick<Session, 'cover' | 'state' | 'progress'> | undefined;
  size?: number;
  className?: string;
  /** O ícone do cabeçalho do mixer: onde a porta pousa e de onde a capa volta (#68). */
  doorTarget?: boolean;
}) {
  const { mode, lit } = session ? coverProps(session) : { mode: 'gray' as const, lit: null };
  return (
    <LedCover
      cover={session?.cover ?? null}
      size={size}
      mode={mode}
      lit={lit}
      className={cx(className, doorTarget && target.target)}
    />
  );
}
