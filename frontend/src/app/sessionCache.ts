import type { QueryClient } from '@tanstack/react-query';

import type { Session } from '../api/types';
import { queryKeys } from './queryKeys';

/** Chave da mutação que exclui uma música (`useDeleteSession`): o `/ws` sabe quem excluiu. */
export const deleteSessionKey = ['sessions', 'delete'] as const;

/** A música está sendo (ou foi) excluída por este aparelho, e não por outro. */
export function deletedHere(queryClient: QueryClient, id: string): boolean {
  return queryClient
    .getMutationCache()
    .findAll({ mutationKey: deleteSessionKey })
    .some(
      (mutation) =>
        mutation.state.status !== 'error' &&
        (mutation.state.variables as Session | undefined)?.id === id,
    );
}

/**
 * Tira o detalhe da música excluída do cache. Com a tela da música ainda aberta (o "Descartar"
 * volta para a Biblioteca logo depois), tirar já faria a tela pedir a música de novo: um 404, e a
 * tela piscando "não encontrada" antes de sair. Então espera a tela sair e só então tira.
 */
export function dropDeletedSession(queryClient: QueryClient, id: string): void {
  const cache = queryClient.getQueryCache();
  const query = cache.find({ queryKey: queryKeys.session(id), exact: true });
  if (!query) return;
  if (query.getObserversCount() === 0) {
    cache.remove(query);
    return;
  }
  const unsubscribe = cache.subscribe((event) => {
    if (event.query !== query) return;
    if (event.type === 'removed') unsubscribe();
    else if (event.type === 'observerRemoved' && query.getObserversCount() === 0) {
      unsubscribe();
      cache.remove(query);
    }
  });
}
