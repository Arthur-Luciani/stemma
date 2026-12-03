import type { Session } from '../../api/types';
import { coverProps } from '../../lib/session';
import { cx } from '../../ui/cx';
import { LedCover } from '../../ui/LedCover';
import target from '../door/DoorTarget.module.css';
import { usePlayerSnapshot } from '../player/hooks';

/** Capa em LED da sessão (o ícone pequeno): pelo estado, como no `coverProps` (ADR 0021/0026). */
export function SessionCover({
  session,
  size,
  className,
  doorTarget = false,
}: {
  session: Pick<Session, 'id' | 'cover' | 'state' | 'progress' | 'error_code'> | undefined;
  size?: number;
  className?: string;
  /** O ícone do cabeçalho do mixer: onde a porta pousa e de onde a capa volta (#68). */
  doorTarget?: boolean;
}) {
  // Só o ícone da música do player viaja até a barrinha (o nome da View Transition é único).
  const playing = usePlayerSnapshot().sessionId;
  const { mode, lit, signal, defect } = session
    ? coverProps(session)
    : { mode: 'gray' as const, lit: null, signal: null, defect: false };
  return (
    <LedCover
      cover={session?.cover ?? null}
      size={size}
      mode={mode}
      lit={lit}
      signal={signal}
      defect={defect}
      className={cx(
        className,
        doorTarget && target.landing,
        doorTarget && session?.id === playing && target.target,
      )}
    />
  );
}
