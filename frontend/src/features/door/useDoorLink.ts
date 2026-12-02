import { useQueryClient } from '@tanstack/react-query';
import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router';

import { getCoverPanel, type CoverPanel } from '../../api/endpoints';
import type { Session } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { sessionPath } from '../../lib/session';
import { door, shouldOpen } from './door';

type DoorSession = Pick<Session, 'id' | 'title' | 'artist' | 'cover' | 'state'>;

/**
 * Quanto o toque espera o painel grande antes de abrir a porta. Ele é buscado já no toque
 * (`pointerdown`); se não chegar a tempo, a porta inteira usa o ícone 16×16, sem trocar no ar.
 */
export const PANEL_WAIT_MS = 300;

/**
 * Props dos links que abrem uma música (linha da Biblioteca, "Abrir mixer"): abre pela porta
 * quando ela cabe (`shouldOpen`) e deixa o link seguir normal no resto. A porta parte do ícone de
 * LED da linha (`[data-door-row]` → `[data-led]`). O painel grande é buscado já no toque.
 */
export function useDoorLink(session: DoorSession) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const fetchPanel = (): Promise<CoverPanel | null> => {
    if (session.state !== 'ready' || !session.cover) return Promise.resolve(null);
    // Sem o painel grande, a porta usa o ícone 16×16 ampliado: o erro não importa aqui.
    return client
      .query({
        queryKey: queryKeys.coverPanel(session.id, session.cover),
        queryFn: ({ signal }) => getCoverPanel(session.id, signal),
        staleTime: Infinity,
        retry: false,
      })
      .catch(() => null);
  };
  const prefetch = () => {
    void fetchPanel();
  };
  return {
    onPointerDown: prefetch,
    onFocus: prefetch,
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!shouldOpen(session)) return;
      const row = event.currentTarget.closest('[data-door-row]');
      const icon = row?.querySelector('[data-led]') ?? event.currentTarget;
      event.preventDefault();
      const timeout = new Promise<null>((resolve) => {
        window.setTimeout(() => {
          resolve(null);
        }, PANEL_WAIT_MS);
      });
      void Promise.race([fetchPanel(), timeout]).then((panel) => {
        door.open(
          session,
          icon,
          () => {
            void navigate(sessionPath(session.id), { viewTransition: true });
          },
          panel,
        );
      });
    },
  };
}
