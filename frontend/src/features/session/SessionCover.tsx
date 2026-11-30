import type { Session } from '../../api/types';
import { coverProps } from '../../lib/session';
import { LedCover } from '../../ui/LedCover';

/** Capa em LED da sessão: cor ou cinza pelo estado, acendendo com a separação. */
export function SessionCover({
  session,
  size,
  className,
}: {
  session: Pick<Session, 'cover' | 'state' | 'progress'> | undefined;
  size?: number;
  className?: string;
}) {
  const { mode, lit } = session ? coverProps(session) : { mode: 'gray' as const, lit: null };
  return (
    <LedCover
      cover={session?.cover ?? null}
      size={size}
      mode={mode}
      lit={lit}
      className={className}
    />
  );
}
