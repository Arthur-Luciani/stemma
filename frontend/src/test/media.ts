import { STANDALONE_QUERY } from '../lib/standaloneMode';
import { DESKTOP_QUERY, LANDSCAPE_QUERY, REDUCED_MOTION_QUERY } from '../ui/useMediaQuery';

let desktop = false;
let landscape = false;
let standalone = false;
let reducedMotion = false;
const listeners = new Set<() => void>();

/** `matchMedia` falso: só entende as queries de desktop, celular deitado, app instalado e menos
 * movimento. Padrão: celular em pé no navegador, com animação. */
export function installMatchMedia(): void {
  window.matchMedia = (query: string) =>
    ({
      matches:
        (query === DESKTOP_QUERY && desktop) ||
        (query === LANDSCAPE_QUERY && landscape) ||
        (query === STANDALONE_QUERY && standalone) ||
        (query === REDUCED_MOTION_QUERY && reducedMotion),
      media: query,
      onchange: null,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
}

export function setDesktop(value: boolean): void {
  desktop = value;
  listeners.forEach((listener) => {
    listener();
  });
}

/** Gira o celular (deitado ou em pé) e avisa quem escuta, como o `change` do navegador. */
export function setLandscape(value: boolean): void {
  landscape = value;
  listeners.forEach((listener) => {
    listener();
  });
}

export function setStandalone(value: boolean): void {
  standalone = value;
}

export function setReducedMotion(value: boolean): void {
  reducedMotion = value;
}

export function resetViewport(): void {
  desktop = false;
  landscape = false;
  standalone = false;
  reducedMotion = false;
}
