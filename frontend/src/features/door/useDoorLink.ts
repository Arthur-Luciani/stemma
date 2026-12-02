import { useQueryClient } from '@tanstack/react-query';
import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router';

import { getCoverPanel } from '../../api/endpoints';
import type { Session } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { sessionPath } from '../../lib/session';
import { door, shouldOpen } from './door';

type DoorSession = Pick<Session, 'id' | 'title' | 'artist' | 'cover' | 'state'>;

/**
 * Props dos links que abrem uma música (linha da Biblioteca, "Abrir mixer"): abre pela porta
 * quando ela cabe (`shouldOpen`) e deixa o link seguir normal no resto. A porta parte do ícone de
 * LED da linha (`[data-door-row]` → `[data-led]`). O painel grande é buscado já no toque.
 */
export function useDoorLink(session: DoorSession) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const prefetch = () => {
    if (session.state !== 'ready' || !session.cover) return;
    // Sem o painel grande, a porta usa o ícone 16×16 ampliado: o erro não importa aqui.
    client
      .query({
        queryKey: queryKeys.coverPanel(session.id, session.cover),
        queryFn: ({ signal }) => getCoverPanel(session.id, signal),
        staleTime: Infinity,
      })
      .catch(() => undefined);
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
      prefetch();
      door.open(session, icon, () => {
        void navigate(sessionPath(session.id), { viewTransition: true });
      });
    },
  };
}
