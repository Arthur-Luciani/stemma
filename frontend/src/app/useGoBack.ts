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
    if (location.key !== 'default') void navigate(-1);
    else void navigate(fallback, { replace: true });
  }, [location.key, navigate, fallback]);
}
