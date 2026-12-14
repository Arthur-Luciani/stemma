import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { Session } from '../../api/types';
import { coverPanelQuery } from '../cover/panelQuery';

/** Painéis buscados ao mesmo tempo: pouco, para não disputar o servidor com o resto da tela. */
export const PREFETCH_CONCURRENCY = 2;

type PrefetchSession = Pick<Session, 'id' | 'cover' | 'state'>;

/** Só música pronta com capa tem painel (a mesma regra da porta). */
function hasPanel(session: PrefetchSession): session is PrefetchSession & { cover: string } {
  return session.state === 'ready' && session.cover !== null;
}

/** Roda `fn` quando o navegador estiver ocioso (ou logo depois, onde não há `requestIdleCallback`). */
function whenIdle(fn: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(fn, { timeout: 2000 });
    return () => {
      window.cancelIdleCallback(handle);
    };
  }
  const handle = window.setTimeout(fn, 200);
  return () => {
    window.clearTimeout(handle);
  };
}

/**
 * Pré-carrega em segundo plano os painéis 48×48 das músicas prontas com capa que a Biblioteca
 * mostra, para a porta (`useDoorLink`) abrir já em 48×48 sem depender dos 300 ms do toque (#239).
 * Espera o navegador ficar ocioso e busca poucos por vez, em ordem. Erro é silencioso e não
 * deixa nada preso: o toque tenta de novo. Quem já está no cache (staleTime infinito) é pulado.
 */
export function usePrefetchCoverPanels(sessions: readonly PrefetchSession[]): void {
  const client = useQueryClient();
  // Chave estável: só refaz quando muda o conjunto de (id, capa) elegíveis, não a cada render.
  const key = sessions
    .filter(hasPanel)
    .map((s) => `${s.id}|${s.cover}`)
    .join('\n');

  useEffect(() => {
    if (key === '') return;
    const queue = key.split('\n').map((entry) => {
      const [id = '', cover = ''] = entry.split('|');
      return { id, cover };
    });
    let cancelled = false;

    const worker = async () => {
      for (let next = queue.shift(); next && !cancelled; next = queue.shift()) {
        await client.query(coverPanelQuery(next.id, next.cover)).catch(() => undefined);
      }
    };
    const cancelIdle = whenIdle(() => {
      for (let i = 0; i < PREFETCH_CONCURRENCY; i += 1) void worker();
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [client, key]);
}
