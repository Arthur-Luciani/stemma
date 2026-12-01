import { useState } from 'react';
import { useLocation } from 'react-router';

/**
 * PC (#115): o Adicionar abre em painel sobre a Biblioteca. O link leva a busca da Biblioteca de
 * onde se saiu (`state.library`), para o fundo mostrar a mesma lista; fechar volta no histórico
 * para a URL de verdade.
 */
export interface AddLinkState {
  library?: string;
}

/** O `state` dos links para o `/add`: a busca da Biblioteca, se é dela que se sai. */
export function useAddLinkState(): AddLinkState | undefined {
  const location = useLocation();
  return location.pathname === '/' ? { library: location.search } : undefined;
}

/**
 * A busca da Biblioteca que fica por trás do painel (vazia = a Biblioteca padrão). Lida uma vez,
 * ao abrir: buscar e escolher no Adicionar trocam a URL, e o `state` não vai junto.
 */
export function useBackgroundLibrary(): string {
  const state = useLocation().state as AddLinkState | null;
  const [library] = useState(() => (typeof state?.library === 'string' ? state.library : ''));
  return library;
}
