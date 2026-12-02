import { createContext, useContext, useSyncExternalStore } from 'react';

import {
  PREVIEW_SECONDS,
  type PreviewPlayer,
  type PreviewSnapshot,
} from '../../audio/PreviewPlayer';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';

/** A prévia de 30 s do Adicionar (#79); fora dele (sem provider), `null`. */
export const PreviewContext = createContext<PreviewPlayer | null>(null);

const NO_PREVIEW: PreviewSnapshot = { url: null, status: 'idle', position: 0 };
const noop = () => () => undefined;

/** A prévia em andamento (de qualquer resultado). Sem provider (fora do Adicionar), nada. */
export function usePreviewState(): PreviewSnapshot & { player: PreviewPlayer | null } {
  const player = useContext(PreviewContext);
  const snapshot = useSyncExternalStore(
    player?.subscribe ?? noop,
    player ? player.getSnapshot : () => NO_PREVIEW,
  );
  return { ...snapshot, player };
}

/** Estado da prévia de um resultado: `idle` se a prévia em andamento é de outro. */
export function usePreview(sourceUrl: string) {
  const { player, ...snapshot } = usePreviewState();
  const mine = snapshot.url === sourceUrl;
  return {
    available: player !== null,
    status: mine ? snapshot.status : 'idle',
    position: mine ? snapshot.position : 0,
    toggle: () => player?.toggle(sourceUrl),
  };
}

export function previewTime(position: number): string {
  return strings.preview.time(
    formatDuration(Math.floor(position)),
    formatDuration(PREVIEW_SECONDS),
  );
}

/** Fração tocada (0–1), para as barras laranja. */
export function previewProgress(position: number): number {
  return Math.min(1, Math.max(0, position / PREVIEW_SECONDS));
}
