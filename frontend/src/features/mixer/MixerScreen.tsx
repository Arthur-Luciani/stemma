import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import type { Session } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { ErrorState } from '../../ui/EmptyState';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { ChangeCover } from '../cover/ChangeCover';
import { EditSessionDialog } from '../library/SessionDialogs';
import { DesktopMixer } from './DesktopMixer';
import { ExportSheet } from './ExportPanel';
import { useAudioEngine, usePeaks } from './hooks';
import styles from './MixerScreen.module.css';
import { nextPinnedPreset } from './presets';
import { usePresetOrigin } from './presetOrigin';
import { usePresetsNav } from './presetsNav';
import { PresetsScreen } from './PresetsScreen';
import { SimpleMixer } from './SimpleMixer';
import { ORIGINAL_SPEED_PCT, speedSide, stepSpeedHeld } from '../../audio/speed';
import { TrainingDrawer } from '../training/TrainingDrawer';
import { TRAINING_PARAM, setUserSpeed } from '../training/training';
import { TrainingDrag, TrainingDragContext } from '../training/trainingDrag';
import { useClickBeats } from '../training/useClick';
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
 * No celular, a tela sai só da `view`.
 */
export function MixerScreen({ session, fallback }: { session: Session; fallback: ReactNode }) {
  const isDesktop = useIsDesktop();
  const [view, setView, clearView] = useUrlParam('view', { viewTransition: true });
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
  useClickBeats(session, engine);
  const { state, dispatch, presets, preset } = mixer;
  const origin = usePresetOrigin(preset);
  const duration = engine?.duration || session.duration_s || 0;
  // Um editor só para a música inteira: trocar de view ou girar não desmonta, e o loop segue
  // até sair da tela da música (ADR 0027).
  const sections = useSectionEditor(session.id, engine, duration);
  const [panel] = useUrlParam(PANEL_PARAM);
  // O lado do original em que a velocidade estava quando a tecla [ ou ] foi apertada.
  const heldSide = useRef<-1 | 0 | 1>(0);
  // O canal de arrasto entre o puxador (nas telas) e a gaveta do Treino.
  const [trainingDrag] = useState(() => new TrainingDrag());
  const [training, openTraining, closeTraining] = useUrlParam(TRAINING_PARAM);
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
        // A tecla 0 é a tecla 100%: volta ao original e desliga a rampa (#249).
        case 'resetSpeed':
          setUserSpeed(engine, ORIGINAL_SPEED_PCT);
          break;
        // Treino (#215): V abre/fecha a janelinha; C liga o clique (só com batidas medidas);
        // [ e ] andam 1 BPM (5% sem BPM), como o − e o + do painel.
        case 'training':
          if (training === null) openTraining('1');
          else closeTraining();
          break;
        case 'click':
          if (engine && session.has_beats === true) {
            engine.setClickEnabled(!engine.clickSettings.enabled);
          }
          break;
        // Segurar [ ou ] anda de 1 BPM e para no 100%: sem acelerar de 5 em 5 (#249).
        case 'speedStep':
          if (engine) {
            const current = engine.speed * 100;
            if (!action.repeat) heldSide.current = speedSide(current);
            const next = stepSpeedHeld(
              current,
              action.direction,
              session.bpm,
              action.repeat ? heldSide.current : 0,
            );
            setUserSpeed(engine, next.pct);
          }
          break;
        case 'nextPreset': {
          const next = nextPinnedPreset(presets, preset);
          if (next) dispatch({ type: 'preset', preset: next });
          break;
        }
      }
    },
    [
      engine,
      dispatch,
      presets,
      preset,
      sections,
      sectionsShown,
      setSectionParam,
      training,
      openTraining,
      closeTraining,
      session.has_beats,
      session.bpm,
    ],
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
  // Mixagem e Trechos são estados do mesmo `SimpleMixer`: animam por dentro (R19), sem View
  // Transition por cima.
  const openView = (next: string) => {
    setView(next, { viewTransition: false });
  };

  return (
    <TrainingDragContext.Provider value={trainingDrag}>
      {isDesktop ? (
        <DesktopMixer {...props} />
      ) : view === PRESETS_VIEW ? (
        <PresetsScreen session={session} engine={engine} mixer={props.mixer} />
      ) : (
        // A Mixagem e os Trechos são o mixer simples com uma parte trocada (R19, ADR 0026 e 0024).
        <SimpleMixer
          {...props}
          view={view === MIXING_VIEW || view === SECTIONS_VIEW ? view : null}
          origin={origin}
          onCloseView={clearView}
          onOpenMixing={() => {
            openView(MIXING_VIEW);
          }}
          onOpenSections={() => {
            openView(SECTIONS_VIEW);
          }}
        />
      )}
      {/* A gaveta do Treino é da tela da música (#229): uma só, aberta pelo puxador de qualquer view. */}
      {!isDesktop && (
        <TrainingDrawer
          session={session}
          engine={engine}
          open={training !== null}
          onClose={closeTraining}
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
    </TrainingDragContext.Provider>
  );
}
