import { useSyncExternalStore } from 'react';

/**
 * Desktop: 900px de largura **e** 600px de altura. O celular deitado (~950×420) fica no
 * layout de celular. Os `@media` dos CSS Modules repetem esta mesma query: mude junto.
 */
export const DESKTOP_QUERY = '(min-width: 900px) and (min-height: 600px)';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => {
        media.removeEventListener('change', onChange);
      };
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Desktop (topbar, tabela, card de identidade, dock); ver `DESKTOP_QUERY`. */
export function useIsDesktop(): boolean {
  return useMediaQuery(DESKTOP_QUERY);
}

/**
 * Celular deitado (#84): mixer, Trechos e Mixagem com desenho próprio; as outras telas viram a
 * coluna em pé centralizada e as gavetas, painéis laterais. Não se sobrepõe ao `DESKTOP_QUERY`
 * (que pede 600px de altura): tablets deitados ficam no PC. Os `@media` dos CSS Modules repetem
 * esta mesma query: mude junto.
 */
export const LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 599px)';

/** Celular deitado; ver `LANDSCAPE_QUERY`. Girar troca só o layout, nunca a URL ou a tela. */
export function useIsLandscape(): boolean {
  return useMediaQuery(LANDSCAPE_QUERY);
}

/** Quem pediu menos movimento no sistema: animações viram troca direta. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
