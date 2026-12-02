import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';

/**
 * "‹" das telas que saem da Biblioteca (ADR 0020): volta no histórico quando a entrada anterior é
 * do app, senão (link aberto direto, PWA recém-aberto) troca a entrada pela `fallback`. Assim o
 * "‹" e o back do Android fazem a mesma coisa e não empilham a Biblioteca duas vezes.
 */
export function useGoBack(fallback = '/') {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback(() => {
    // O `idx` que o BrowserRouter guarda no history.state diz se há entrada do app atrás. A
    // `location.key` não serve sozinha: um `replace` (busca do Adicionar) também troca a key.
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    const inApp = idx !== undefined ? idx > 0 : location.key !== 'default';
    if (inApp) void navigate(-1);
    else void navigate(fallback, { replace: true, viewTransition: true });
  }, [location.key, navigate, fallback]);
}
