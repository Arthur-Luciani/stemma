import { Outlet, useMatch, useMatches } from 'react-router';

import { AboutDialog } from '../features/about/AboutDialog';
import { DoorLayer } from '../features/door/DoorLayer';
import { MiniPlayer } from '../features/player/MiniPlayer';
import { usePlayerSnapshot } from '../features/player/hooks';
import { ProcessingDock } from '../features/processing/ProcessingDock';
import { ProcessingPill } from '../features/processing/ProcessingPill';
import { cx } from '../ui/cx';
import { ToastProvider } from '../ui/Toast';
import { useIsDesktop } from '../ui/useMediaQuery';
import styles from './AppLayout.module.css';
import { AddButton, Topbar } from './Navigation';
import type { RouteHandle } from './routes';
import { UpdatePrompt } from './UpdatePrompt';
import { useLiveEvents } from './useLiveEvents';

/**
 * Casca do app (ADR 0020): topbar no PC; no celular, sem bottom nav, uma linha de pé com a pílula
 * de processamento e, na Biblioteca, o Adicionar. A barrinha fica acima da linha.
 */
export function AppLayout() {
  useLiveEvents();
  const isDesktop = useIsDesktop();
  const handles = useMatches().map((m) => m.handle as RouteHandle | undefined);
  const fullscreen = handles.some((h) => h?.fullscreen);
  // A Biblioteca é a tela inicial: é nela que fica o Adicionar do celular e, no PC, a barra
  // lateral com a barrinha no pé (#114).
  const home = handles.some((h) => h?.home);
  const overLibrary = handles.some((h) => h?.overLibrary);
  // A tela da música que está no player já tem o transporte: a barrinha some só nela. Na tela
  // de outra música (processando, falhou, rascunho), ela continua à vista (#92).
  const playerSession = usePlayerSnapshot().sessionId;
  const openedSession = useMatch('/sessions/:id')?.params.id ?? null;
  const inMixer = playerSession !== null && openedSession === playerSession;
  const withBar = playerSession !== null && !inMixer;

  return (
    // A casca envolve o ToastProvider para os toasts herdarem os offsets da linha e da barrinha.
    <div
      className={cx(
        isDesktop ? styles.desktop : fullscreen ? styles.fullscreen : styles.mobile,
        isDesktop && (home || overLibrary) && styles.library,
        withBar && styles.withBar,
      )}
    >
      <ToastProvider>
        <UpdatePrompt />
        {isDesktop && <Topbar />}
        <main className={styles.main}>
          <Outlet />
        </main>
        {isDesktop ? (
          <ProcessingDock />
        ) : (
          !fullscreen && (
            <div className={styles.footRow}>
              <ProcessingPill />
              {home && <AddButton />}
            </div>
          )
        )}
        <MiniPlayer hidden={inMixer} />
        <AboutDialog />
        <DoorLayer />
      </ToastProvider>
    </div>
  );
}
