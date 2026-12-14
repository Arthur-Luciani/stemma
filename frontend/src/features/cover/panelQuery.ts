import { queryOptions } from '@tanstack/react-query';

import { getCoverPanel } from '../../api/endpoints';
import { queryKeys } from '../../app/queryKeys';

/**
 * Query do painel 48×48 da capa. Única definição: a porta, o acompanhamento, o Media Session e o
 * pré-carregamento da Biblioteca compartilham a mesma chave e as mesmas opções, então alimentam
 * o mesmo cache. `retry: false` + `staleTime: Infinity`: um erro não fica "travado" (a próxima
 * busca, no toque, tenta de novo) e um painel que chegou nunca é buscado outra vez.
 */
export function coverPanelQuery(id: string, cover: string | null) {
  return queryOptions({
    queryKey: queryKeys.coverPanel(id, cover),
    queryFn: ({ signal }) => getCoverPanel(id, signal),
    staleTime: Infinity,
    retry: false,
  });
}
