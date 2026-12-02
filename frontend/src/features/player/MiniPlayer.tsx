import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Link } from 'react-router';

import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { player } from '../../audio/player';
import { sessionPath } from '../../lib/session';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { Spinner } from '../../ui/Spinner';
import { usePresence } from '../../ui/usePresence';
import { usePlaybackState, usePlayhead } from '../mixer/hooks';
import { useSession } from '../session/hooks';
import { SessionCover } from '../session/SessionCover';
import target from '../door/DoorTarget.module.css';
import styles from './MiniPlayer.module.css';
import { useMediaSession, usePlayerSnapshot } from './hooks';

/**
 * Barrinha de reprodução do app: aparece fora do mixer enquanto há música no player.
 * Tocar na barra volta à tela da música (o mixer). `hidden` (no mixer) só a esconde: o Media Session
 * continua ligado ao player.
 */
export function MiniPlayer({ hidden }: { hidden: boolean }) {
  const { sessionId, engine, error } = usePlayerSnapshot();
  const session = useSession(sessionId ?? '', sessionId !== null).data;
  useMediaSession(engine, session);

  // Não carregou: some, em vez de ficar uma barra morta.
  useEffect(() => {
    if (error) player.close();
  }, [error]);

  // Fechar (✕) faz a barrinha sair animada: guarda a última música até a saída terminar.
  const root = useRef<HTMLElement | null>(null);
  const visible = sessionId !== null && !error;
  const [shown, setShown] = useState<Shown | null>(null);
  if (
    visible &&
    (shown?.sessionId !== sessionId || shown.engine !== engine || shown.session !== session)
  )
    setShown({ sessionId, engine, session });
  const { mounted, closing } = usePresence(visible, root);
  // Entra animada só quando uma música nova aparece fora do mixer. Ao sair do mixer ela só
  // reaparece: a capa viaja até ela pela View Transition (ADR 0024).
  const [seen, setSeen] = useState<string | null>(null);
  const [entering, setEntering] = useState(false);
  if (visible && sessionId !== seen) {
    setSeen(sessionId);
    setEntering(!hidden);
  }
  if (hidden && entering) setEntering(false);

  // No mixer da própria música ela só se esconde, sem animar.
  if (hidden || !mounted || !shown) return null;
  return (
    <Bar
      ref={root}
      sessionId={shown.sessionId}
      engine={shown.engine}
      session={shown.session}
      entering={entering}
      closing={closing}
      onEntered={() => {
        setEntering(false);
      }}
    />
  );
}

interface BarProps {
  sessionId: string;
  engine: AudioEngine | null;
  session: Session | undefined;
  entering: boolean;
  closing: boolean;
  onEntered: () => void;
}

interface Shown {
  sessionId: string;
  engine: AudioEngine | null;
  session: Session | undefined;
}

const Bar = forwardRef<HTMLElement, BarProps>(function Bar(
  { sessionId, engine, session, entering, closing, onEntered },
  ref,
) {
  const root = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => root.current as HTMLElement);
  const state = usePlaybackState(engine);
  usePlayhead(engine, root);

  const title = session?.title ?? '';
  const artist = session?.artist ?? '';
  const playing = state === 'playing' || state === 'buffering';
  const loading = engine === null || state === 'loading' || state === 'buffering';

  return (
    <section
      ref={root}
      className={cx(
        styles.bar,
        loading && styles.loading,
        entering && styles.entering,
        closing && styles.closing,
      )}
      aria-label={strings.player.region}
      aria-busy={loading}
      data-player-bar
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && entering) onEntered();
      }}
    >
      <Link
        to={sessionPath(sessionId)}
        viewTransition
        className={styles.open}
        aria-label={strings.player.openMixer(title, artist)}
      >
        <span className={cx(styles.coverBox, target.target)} data-playing={state === 'playing'}>
          <SessionCover session={session} className={styles.cover} />
        </span>
        <span className={styles.text}>
          <span className={styles.title}>{title}</span>
          <span className={styles.artist}>{artist}</span>
        </span>
      </Link>
      <button
        type="button"
        className={styles.play}
        aria-label={playing ? strings.player.pause : strings.player.play}
        disabled={engine === null}
        onClick={() => {
          engine?.toggle();
        }}
      >
        {state === 'buffering' || engine === null ? (
          <Spinner />
        ) : (
          <Icon name={playing ? 'pause' : 'play_arrow'} filled size={28} />
        )}
      </button>
      <button
        type="button"
        className={styles.close}
        aria-label={strings.player.close}
        onClick={() => {
          player.close();
        }}
      >
        <Icon name="close" size={22} />
      </button>
      <div
        className={styles.progress}
        role="progressbar"
        aria-label={strings.player.progress}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={styles.fill} />
      </div>
    </section>
  );
});
