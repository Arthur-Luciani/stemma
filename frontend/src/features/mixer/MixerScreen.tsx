import { useCallback, useEffect, useRef, type ReactNode } from 'react';

import type { Session } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { ErrorState } from '../../ui/EmptyState';
import { useIsDesktop, useIsLandscape } from '../../ui/useMediaQuery';
import { ChangeCover } from '../cover/ChangeCover';
import { EditSessionDialog } from '../library/SessionDialogs';
import { DesktopMixer } from './DesktopMixer';
import { ExportSheet } from './ExportPanel';
import { useAudioEngine, usePeaks } from './hooks';
import styles from './MixerScreen.module.css';
import { MixingScreen } from './MixingScreen';
import { nextPinnedPreset } from './presets';
import { usePresetOrigin } from './presetOrigin';
import { usePresetsNav } from './presetsNav';
import { PresetsScreen } from './PresetsScreen';
import { SectionsScreen } from './SectionsScreen';
import { SimpleMixer } from './SimpleMixer';
import { skip, useMixerShortcuts, type ShortcutAction } from './shortcuts';
import { useMixer } from './useMixer';
import { useSectionEditor } from './useSectionEditor';
import {
  CURRENT_MIX_PRESET,
  COVER_PARAM,
  EDIT_PARAM,
  EXPORT_PARAM,
  MIXING_VIEW,
  PANEL_PARAM,
  PRESETS_PANEL,
  PRESETS_VIEW,
  SECTION_CREATE,
  SECTION_EDIT_PARAM,
  SECTIONS_VIEW,
  type MixerViewProps,
} from './views';

/**
 * O mixer da música pronta, dentro da tela da música (`/sessions/:id`, #92). Conecta-se ao
 * player (o engine nasce aqui, sem tocar sozinho) e mostra o `fallback` (a tela de acompanhamento na pronta, ou o cabeçalho mínimo)
 * até o mix carregar, para a virada do processando não piscar um "carregando".
 *
 * No celular, a tela sai só da `view` (#84): em pé e deitado é o mesmo componente, que troca só o
 * layout. Girar não perde o trecho ativo, o rascunho do editor nem a gaveta aberta.
 */
export function MixerScreen({ session, fallback }: { session: Session; fallback: ReactNode }) {
  const isDesktop = useIsDesktop();
  const landscape = useIsLandscape();
  const [view, setView, clearView] = useUrlParam('view');
  const [exportParam, openExport, closeExport] = useUrlParam(EXPORT_PARAM);
  const [edit, openEdit, closeEdit] = useUrlParam(EDIT_PARAM);
  const [cover, , closeCover] = useUrlParam(COVER_PARAM);
  // Presets: a tela do celular (`?view=presets`) ou o painel do PC (`?painel=presets`).
  const screenNav = usePresetsNav('screen');
  const panelNav = usePresetsNav('panel');
  const presetsNav = isDesktop ? panelNav : screenNav;

  const { engine, error } = useAudioEngine(session.id);
  const peaks = usePeaks(session.id);
  const mixer = useMixer(session.id, engine);
  const { state, dispatch, presets, preset } = mixer;
  const origin = usePresetOrigin(preset);
  const duration = engine?.duration || session.duration_s || 0;
  // Um editor só para a música inteira: trocar de view ou girar não desmonta, e o loop segue
  // até sair da tela da música (ADR 0027).
  const sections = useSectionEditor(session.id, engine, duration);
  const [panel] = useUrlParam(PANEL_PARAM);
  const [, setSectionParam] = useUrlParam(SECTION_EDIT_PARAM);
  // O rascunho e a dica são da tela de Trechos (no PC, da coluna): sair dela os descarta, e um
  // Novo trecho sem fim volta ao loop de antes. O loop continua.
  const sectionsShown = isDesktop ? panel !== PRESETS_PANEL : view === SECTIONS_VIEW;
  const leaveSections = useRef(sections.leave);
  useEffect(() => {
    leaveSections.current = sections.leave;
  }, [sections.leave]);
  useEffect(() => {
    if (!sectionsShown) leaveSections.current();
  }, [sectionsShown]);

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
        // A, B, ⇧←→ e Esc são da coluna Trechos (com os presets abertos, não fazem nada).
        case 'markStart':
          if (sectionsShown) sections.markStart();
          break;
        case 'markEnd':
          if (sectionsShown && sections.markEnd()) setSectionParam(SECTION_CREATE);
          break;
        case 'fine':
          if (sectionsShown) sections.step(action.delta);
          break;
        case 'cancel':
          if (sectionsShown) sections.cancel();
          break;
        case 'nextSection':
          sections.next();
          break;
        case 'loop':
          sections.toggleLoop();
          break;
        case 'nextPreset': {
          const next = nextPinnedPreset(presets, preset);
          if (next) dispatch({ type: 'preset', preset: next });
          break;
        }
      }
    },
    [engine, dispatch, presets, preset, sections, sectionsShown, setSectionParam],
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
    if (!mixer.loadError) return fallback;
    return (
      <div className={styles.page}>
        <ErrorState title={strings.errors.loadFailed} />
      </div>
    );
  }

  const props: MixerViewProps = {
    session,
    engine,
    peaks,
    mixer: { ...mixer, state },
    sections,
    duration,
    exportOpen: exportParam !== null,
    onOpenExport: () => {
      openExport('1');
    },
    onCloseExport: closeExport,
    onEdit: () => {
      openEdit('1');
    },
    onSavePreset: () => {
      presetsNav.open(CURRENT_MIX_PRESET);
    },
    onManagePresets: () => {
      presetsNav.open();
    },
  };
  const openSections = () => {
    setView(SECTIONS_VIEW);
  };

  return (
    <>
      {isDesktop ? (
        <DesktopMixer {...props} />
      ) : view === SECTIONS_VIEW ? (
        <SectionsScreen {...props} onBack={clearView} />
      ) : view === PRESETS_VIEW ? (
        <PresetsScreen session={session} engine={engine} mixer={props.mixer} />
      ) : view === MIXING_VIEW && landscape ? (
        <MixingScreen {...props} origin={origin} onBack={clearView} />
      ) : (
        // Em pé, a Mixagem é o mixer simples com uma parte trocada (R19, ADR 0026).
        <SimpleMixer
          {...props}
          mixing={view === MIXING_VIEW}
          origin={origin}
          onCloseMixing={clearView}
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
      {cover !== null && <ChangeCover session={session} onClose={closeCover} />}
    </>
  );
}
