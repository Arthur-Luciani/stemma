import { useEffect, useMemo, useState } from 'react';

import type { Session } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import { displayName } from '../../lib/session';
import { strings } from '../../strings';
import { REDUCED_MOTION_QUERY, useMediaQuery } from '../../ui/useMediaQuery';
import { useCurrentPanel } from '../cover/hooks';
import { useJobs } from '../processing/hooks';
import { useDoneStemPeaks, useSourcePeaks } from './hooks';
import { TrackScene, type SceneData } from './trackScene';
import { isWorking, trackState, trackTexts, type TrackState, type TrackTexts } from './trackState';

/**
 * Descartar a música que falhou: o diálogo de excluir na URL, sem empilhar. Excluída, a tela volta
 * para a Biblioteca, e uma entrada empilhada levaria o back para a música que não existe mais.
 */
export const DISCARD_PARAM = 'descartar';

export interface Track {
  state: TrackState;
  texts: TrackTexts;
  scene: TrackScene;
  working: boolean;
}

/**
 * A cena da tela (uma por música aberta). Ela é criada uma vez e vive enquanto a tela vive; o
 * React só passa os dados novos e o "reduzir movimento". O relógio para ao desmontar.
 */
export function useTrackScene(data: SceneData): TrackScene {
  const reduced = useMediaQuery(REDUCED_MOTION_QUERY);
  const [scene] = useState(() => new TrackScene({ still: reduced }));
  useEffect(() => {
    scene.start();
    return () => {
      scene.stop();
    };
  }, [scene]);
  useEffect(() => {
    scene.setStill(reduced);
  }, [scene, reduced]);
  useEffect(() => {
    scene.update(data);
  }, [scene, data]);
  return scene;
}

/**
 * Tudo da tela de acompanhamento (ADR 0026): o estado vindo do job e da sessão, os textos e a
 * cena que anima o painel, a fita e a %. `ready`: a pronta vista ao vivo (espera "Abrir mixer").
 */
export function useTrack(session: Session): Track {
  const { data: jobs } = useJobs();
  const state = useMemo(() => trackState(session, jobs ?? []), [session, jobs]);
  const { phase } = state;
  // Os peaks de origem existem do fim do download até o fim do job; ficam no cache depois.
  const energy = useSourcePeaks(session.id, phase === 'cover' || phase === 'separating');
  const stems = useDoneStemPeaks(
    session.id,
    phase === 'ready' ? 4 : phase === 'separating' ? state.stemsDone : 0,
  );
  // O painel de 48×48 da capa, o mesmo (e o mesmo cache) da porta e do "Trocar capa".
  const panel = useCurrentPanel(session);
  const data = useMemo<SceneData>(
    () => ({
      phase,
      progress: state.progress,
      failAt: state.failAt,
      position: state.position,
      seed: session.id,
      cover: session.cover,
      panel: panel.data ?? null,
      panelFailed: panel.isError,
      energy,
      stems,
    }),
    [
      phase,
      state.progress,
      state.failAt,
      state.position,
      session.id,
      session.cover,
      panel.data,
      panel.isError,
      energy,
      stems,
    ],
  );
  const scene = useTrackScene(data);
  return {
    state,
    texts: trackTexts(state, session.duration_s),
    scene,
    working: isWorking(phase),
  };
}

/** "Pode sair…", com o que vem depois desta, se houver. */
export function hintText(track: Track, desktop: boolean): string {
  const t = strings.session.track;
  const next = track.state.next;
  return `${desktop ? t.hintPc : t.hint}${next ? ` ${t.afterThis(displayName(next.session))}` : ''}`;
}

export function useDiscard() {
  const [discard, openDiscard, closeDiscard] = useUrlParam(DISCARD_PARAM);
  return {
    open: discard !== null,
    onOpen: () => {
      openDiscard('1', { replace: true });
    },
    onClose: closeDiscard,
  };
}
