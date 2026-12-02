import { useLayoutEffect, useState, type RefObject } from 'react';

/** Teto de segurança da saída: se o `animationend` não vier, desmonta assim mesmo. */
const EXIT_LIMIT_MS = 1000;

/**
 * Presença com saída animada (#68): ao fechar, mantém o elemento montado com `closing` até o
 * `animationend` dele (a gaveta descendo, a barrinha saindo). Sem animação na saída (jsdom,
 * "reduzir movimento" com duração 0) ou sem o elemento, desmonta na hora.
 */
export function usePresence(
  open: boolean,
  ref: RefObject<HTMLElement | null>,
): { mounted: boolean; closing: boolean } {
  const [rendered, setRendered] = useState(open);
  const [wasOpen, setWasOpen] = useState(open);
  // Abrir de novo no meio da saída cancela a saída (derivado no render, sem efeito).
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setRendered(true);
  }
  const closing = !open && rendered;

  useLayoutEffect(() => {
    if (!closing) return;
    const element = ref.current;
    const name = element ? getComputedStyle(element).animationName : '';
    if (!element || !name || name === 'none') {
      setRendered(false);
      return;
    }
    const done = (event?: AnimationEvent) => {
      if (event && event.target !== element) return;
      setRendered(false);
    };
    element.addEventListener('animationend', done);
    element.addEventListener('animationcancel', done);
    const limit = window.setTimeout(done, EXIT_LIMIT_MS);
    return () => {
      element.removeEventListener('animationend', done);
      element.removeEventListener('animationcancel', done);
      window.clearTimeout(limit);
    };
  }, [closing, ref]);

  return { mounted: open || rendered, closing };
}
