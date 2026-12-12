import { useCallback } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

interface UrlParamState {
  /** Quem abriu empilhou uma entrada no histórico; fechar volta (back do Android). */
  urlParam?: string;
}

/**
 * Um parâmetro da query string que controla algo aberto/fechado (sheet, seleção).
 * Abrir empilha no histórico, então o back do Android fecha em vez de sair da tela.
 * Com `viewTransition`, a troca anima pelo roteador (e o back dela, que desfaz a mesma troca).
 */
export function useUrlParam(
  key: string,
  { viewTransition = false }: { viewTransition?: boolean } = {},
) {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const value = params.get(key);

  const set = useCallback(
    (
      next: string,
      {
        replace = false,
        viewTransition: animate = viewTransition,
      }: { replace?: boolean; viewTransition?: boolean } = {},
    ) => {
      const search = new URLSearchParams(location.search);
      search.set(key, next);
      const alreadyOpen = new URLSearchParams(location.search).has(key);
      // Só marca quem empilhou: com `replace` (ou trocando o valor de algo já aberto) não há
      // entrada nova, e fechar não pode voltar no histórico.
      const push = !replace && !alreadyOpen;
      const state: unknown = push ? ({ urlParam: key } satisfies UrlParamState) : location.state;
      void navigate(
        { search: search.toString() },
        { replace: !push, state, viewTransition: animate },
      );
    },
    [key, location.search, location.state, navigate, viewTransition],
  );

  const clear = useCallback(() => {
    const search = new URLSearchParams(location.search);
    if (!search.has(key)) return;
    if ((location.state as UrlParamState | null)?.urlParam === key) {
      void navigate(-1);
      return;
    }
    search.delete(key);
    void navigate({ search: search.toString() }, { replace: true, viewTransition });
  }, [key, location.search, location.state, navigate, viewTransition]);

  return [value, set, clear] as const;
}

/**
 * Troca um parâmetro aberto por outro sem empilhar (ex.: do sheet de ações para o export):
 * quem fechar o novo volta no histórico como se ele tivesse sido aberto direto.
 */
export function useSwapUrlParam() {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback(
    (from: string, to: string, value: string) => {
      const search = new URLSearchParams(location.search);
      const pushed = (location.state as UrlParamState | null)?.urlParam === from;
      search.delete(from);
      search.set(to, value);
      const state: unknown = pushed ? ({ urlParam: to } satisfies UrlParamState) : location.state;
      void navigate({ search: search.toString() }, { replace: true, state });
    },
    [location.search, location.state, navigate],
  );
}
