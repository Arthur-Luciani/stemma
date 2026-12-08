import { useQuery } from '@tanstack/react-query';

import { getHealth } from '../../api/endpoints';
import { queryKeys } from '../../app/queryKeys';

/**
 * `/health` do serviço. A GPU vem de uma sonda que roda uma vez logo após o start
 * (`unknown` até terminar): enquanto for `unknown`, consulta de novo a cada 10 s.
 */
export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => getHealth(signal),
    retry: false,
    refetchInterval: (query) => (query.state.data?.gpu === 'unknown' ? 10_000 : false),
  });
}
