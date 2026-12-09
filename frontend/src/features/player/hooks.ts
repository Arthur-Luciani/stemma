import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { getCoverPanel } from '../../api/endpoints';
import type { Session } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import type { AudioEngine } from '../../audio/AudioEngine';
import { player, type PlayerSnapshot } from '../../audio/player';
import { artworkGrid, ARTWORK_SIZE, renderArtwork } from '../../ui/ledArtwork';
import { usePlaybackState } from '../mixer/hooks';

export function usePlayerSnapshot(): PlayerSnapshot {
  return useSyncExternalStore(player.subscribe, player.getSnapshot);
}

/** O ícone do app: a arte de quem não tem capa (ou enquanto a capa em LED não fica pronta). */
export const APP_ARTWORK: MediaImage = {
  src: `${import.meta.env.BASE_URL}pwa-512x512.png`,
  sizes: '512x512',
  type: 'image/png',
};

/**
 * A arte do Media Session (#195): a capa grande em LED, com moldura e trama, como PNG. O painel
 * vem do `cover.json` (a mesma chave do acompanhamento: trocar a capa busca o novo); sem ele, o
 * ícone em blocos; sem capa, o ícone do app.
 */
export function useMediaArtwork(session: Session | undefined): MediaImage {
  const id = session?.id ?? '';
  const cover = session?.cover ?? null;
  const panel = useQuery({
    queryKey: queryKeys.coverPanel(id, cover),
    queryFn: ({ signal }) => getCoverPanel(id, signal),
    enabled: cover !== null,
    staleTime: Infinity,
    retry: false,
  });
  const settled = cover === null || !panel.isPending;
  const data = panel.data;
  return useMemo(() => {
    const grid = settled ? artworkGrid(data, cover) : null;
    const src = grid ? renderArtwork(grid) : null;
    if (!src) return APP_ARTWORK;
    return { src, sizes: `${String(ARTWORK_SIZE)}x${String(ARTWORK_SIZE)}`, type: 'image/png' };
  }, [settled, data, cover]);
}

/**
 * Media Session: título, artista, capa em LED e play/pause na tela de bloqueio e na notificação
 * do Android. Sem suporte (ou sem engine), nada acontece.
 */
export function useMediaSession(engine: AudioEngine | null, session: Session | undefined): void {
  const state = usePlaybackState(engine);
  const title = session?.title;
  const artist = session?.artist;
  const artwork = useMediaArtwork(session);

  useEffect(() => {
    if (!engine || title === undefined || !('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist,
      artwork: [artwork],
    });
    navigator.mediaSession.setActionHandler('play', () => {
      engine.play();
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      engine.pause();
    });
    return () => {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.setActionHandler('play', null);
      navigator.mediaSession.setActionHandler('pause', null);
    };
  }, [engine, title, artist, artwork]);

  useEffect(() => {
    if (!engine || !('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState =
      state === 'playing' || state === 'buffering' ? 'playing' : 'paused';
  }, [engine, state]);
}
