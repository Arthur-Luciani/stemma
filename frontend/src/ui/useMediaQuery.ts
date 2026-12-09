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
 * Celular deitado (#201): o app é só em pé e pede para girar. Não se sobrepõe ao `DESKTOP_QUERY`
 * (que pede 600px de altura): desktop e tablet deitados não são afetados.
 */
export const ROTATE_QUERY = '(orientation: landscape) and (max-height: 599px)';

/** Quem pediu menos movimento no sistema: animações viram troca direta. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
