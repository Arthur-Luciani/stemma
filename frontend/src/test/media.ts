import { STANDALONE_QUERY } from '../lib/standaloneMode';
import { DESKTOP_QUERY, REDUCED_MOTION_QUERY } from '../ui/useMediaQuery';

let desktop = false;
let standalone = false;
let reducedMotion = false;
const listeners = new Set<() => void>();

/** `matchMedia` falso: só entende as queries de desktop, de app instalado e de menos movimento.
 * Padrão: celular no navegador, com animação. */
export function installMatchMedia(): void {
  window.matchMedia = (query: string) =>
    ({
      matches:
        (query === DESKTOP_QUERY && desktop) ||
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

export function setStandalone(value: boolean): void {
  standalone = value;
}

export function setReducedMotion(value: boolean): void {
  reducedMotion = value;
}

export function resetViewport(): void {
  desktop = false;
  standalone = false;
  reducedMotion = false;
}
