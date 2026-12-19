import { Outlet, useMatch, useMatches } from 'react-router';

import { AboutDialog } from '../features/about/AboutDialog';
import { DoorLayer } from '../features/door/DoorLayer';
import { MiniPlayer } from '../features/player/MiniPlayer';
import { usePlayerSnapshot } from '../features/player/hooks';
import { ProcessingDock } from '../features/processing/ProcessingDock';
import { cx } from '../ui/cx';
import { ToastProvider } from '../ui/Toast';
import { useIsDesktop } from '../ui/useMediaQuery';
import styles from './AppLayout.module.css';
import { AddButton, Topbar } from './Navigation';
import type { RouteHandle } from './routes';
import { RotateNotice } from './RotateNotice';
import { TabBar } from './TabBar';
import { UpdatePrompt } from './UpdatePrompt';
import { useLiveEvents } from './useLiveEvents';

/**
 * Casca do app (ADR 0020, ADR 0038): topbar com as abas das seções no PC; no celular, as abas no
 * pé (fora da tela cheia), a barrinha de reprodução logo acima delas (quando há música) e, na
 * Biblioteca, o Adicionar, que sobe acima da barrinha (#124). O processamento é o ícone do
 * cabeçalho da Biblioteca.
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
          !fullscreen &&
          home && (
            <div className={styles.footRow}>
              <AddButton />
            </div>
          )
        )}
        <MiniPlayer hidden={inMixer} />
        {!isDesktop && !fullscreen && <TabBar placement="bottom" />}
        <AboutDialog />
        <DoorLayer />
        <RotateNotice />
      </ToastProvider>
    </div>
  );
}
