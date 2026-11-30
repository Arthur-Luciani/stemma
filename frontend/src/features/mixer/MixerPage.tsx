import { useCallback, useRef } from 'react';
import { useParams } from 'react-router';

import type { Session } from '../../api/types';
import { NotFound } from '../../app/RouteError';
import { useUrlParam } from '../../app/useUrlParam';
import { sessionPath } from '../../lib/session';
import { strings } from '../../strings';
import { ButtonLink } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { SkeletonList } from '../../ui/Skeleton';
import { useIsDesktop, useMediaQuery } from '../../ui/useMediaQuery';
import { EditSessionDialog } from '../library/SessionDialogs';
import { useOpenedSession } from '../session/hooks';
import { ConsoleMixer } from './ConsoleMixer';
import { DesktopMixer } from './DesktopMixer';
import { ExportSheet } from './ExportPanel';
import { useAudioEngine, usePeaks } from './hooks';
import styles from './MixerPage.module.css';
import { MixingScreen } from './MixingScreen';
import { PresetManager } from './PresetManager';
import { presetStemsFromMix } from './presets';
import { SavePresetDialog } from './SavePresetDialog';
import { SectionsScreen } from './SectionsScreen';
import { SimpleMixer } from './SimpleMixer';
import { skip, useMixerShortcuts, type ShortcutAction } from './shortcuts';
import { useMixer } from './useMixer';
import {
  EDIT_PARAM,
  EXPORT_PARAM,
  MIXING_VIEW,
  PANEL_PARAM,
  PRESETS_PANEL,
  SAVE_PARAM,
  SECTIONS_VIEW,
  type MixerViewProps,
  type SectionKeys,
} from './views';

export const LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 600px)';

/** `/sessions/:id/mix`. */
export function MixerPage() {
  const { id = '' } = useParams();
  const { session, notFound, query } = useOpenedSession(id);

  if (notFound) return <NotFound />;
  if (!session) {
    return (
      <div className={styles.page}>
        {query.isError ? (
          <ErrorState title={strings.errors.loadFailed} />
        ) : (
          <SkeletonList rows={4} thumb={false} label={strings.app.loading} />
        )}
      </div>
    );
  }
  if (session.state !== 'ready') {
    return (
      <div className={styles.page}>
        <EmptyState
          icon="hourglass_empty"
          title={strings.mixer.notReady}
          body={strings.mixer.notReadyBody}
          action={
            <ButtonLink to={sessionPath(session.id)} variant="primary">
              {strings.mixer.openSession}
            </ButtonLink>
          }
        />
      </div>
    );
  }
  // Uma tela por sessão: trocar de sessão recria engine e mix do zero.
  return <MixerScreen key={session.id} session={session} />;
}

function MixerScreen({ session }: { session: Session }) {
  const isDesktop = useIsDesktop();
  const landscape = useMediaQuery(LANDSCAPE_QUERY);
  const [view, setView, clearView] = useUrlParam('view');
  const [exportParam, openExport, closeExport] = useUrlParam(EXPORT_PARAM);
  const [edit, openEdit, closeEdit] = useUrlParam(EDIT_PARAM);
  const [panel, openPanel, closePanel] = useUrlParam(PANEL_PARAM);
  // Salvar preset na URL: o back do Android fecha o diálogo em vez de sair da tela.
  const [saving, openSave, closeSave] = useUrlParam(SAVE_PARAM);

  const { engine, error } = useAudioEngine(session.id);
  const peaks = usePeaks(session.id);
  const mixer = useMixer(session.id, engine);
  const { state, dispatch } = mixer;
  // A e B marcam no trecho ativo da coluna Trechos (PC), que registra o "Marcar aqui" aqui.
  const sectionKeys = useRef<SectionKeys | null>(null);

  const onShortcut = useCallback(
    (action: ShortcutAction) => {
      switch (action.type) {
        case 'toggle':
          engine?.toggle();
          break;
        case 'skip':
          if (engine) skip(engine, action.delta);
          break;
        case 'mute':
        case 'solo':
          dispatch({ type: action.type, stem: action.stem });
          break;
        case 'markA':
          sectionKeys.current?.mark('a');
          break;
        case 'markB':
          sectionKeys.current?.mark('b');
          break;
      }
    },
    [engine, dispatch],
  );
  useMixerShortcuts(isDesktop && state !== null, onShortcut);

  if (error) {
    return (
      <div className={styles.page}>
        <ErrorState title={strings.mixer.loadFailed} body={error} />
      </div>
    );
  }
  if (!state) {
    return (
      <div className={styles.page}>
        {mixer.loadError ? (
          <ErrorState title={strings.errors.loadFailed} />
        ) : (
          <SkeletonList rows={4} thumb={false} label={strings.mixer.loading} />
        )}
      </div>
    );
  }

  const props: MixerViewProps = {
    session,
    engine,
    peaks,
    mixer: { ...mixer, state },
    duration: engine?.duration || session.duration_s || 0,
    exportOpen: exportParam !== null,
    onOpenExport: () => {
      openExport('1');
    },
    onCloseExport: closeExport,
    onEdit: () => {
      openEdit('1');
    },
    onSavePreset: () => {
      openSave('1');
    },
    onManagePresets: () => {
      openPanel(PRESETS_PANEL);
    },
  };
  const openSections = () => {
    setView(SECTIONS_VIEW);
  };

  return (
    <>
      {isDesktop ? (
        <DesktopMixer {...props} sectionKeysRef={sectionKeys} />
      ) : view === SECTIONS_VIEW ? (
        <SectionsScreen {...props} onBack={clearView} />
      ) : landscape ? (
        <ConsoleMixer {...props} onOpenSections={openSections} />
      ) : view === MIXING_VIEW ? (
        <MixingScreen {...props} onBack={clearView} />
      ) : (
        <SimpleMixer
          {...props}
          onOpenMixing={() => {
            setView(MIXING_VIEW);
          }}
          onOpenSections={openSections}
        />
      )}
      {!isDesktop && (
        <ExportSheet
          session={session}
          mixer={props.mixer}
          open={props.exportOpen}
          onClose={closeExport}
        />
      )}
      {edit !== null && <EditSessionDialog session={session} onClose={closeEdit} />}
      {panel === PRESETS_PANEL && (
        <PresetManager
          mixer={props.mixer}
          onClose={closePanel}
          onSaveCurrent={props.onSavePreset}
        />
      )}
      {saving !== null && (
        <SavePresetDialog
          mode="create"
          presets={props.mixer.presets}
          stems={presetStemsFromMix(props.mixer.state.stems)}
          onClose={closeSave}
        />
      )}
    </>
  );
}
