import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** Modais abertos, do mais antigo ao mais novo: só o de cima trata Esc e Tab (um Dialog dentro de um painel). */
const openStack: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalBehavior {
  open: boolean;
  onClose: () => void;
  panelRef: RefObject<HTMLElement | null>;
  initialFocus?: 'first' | 'panel';
  /** Para onde o foco volta ao fechar, se não for quem o tinha ao abrir (a gaveta arrastada). */
  returnFocus?: () => HTMLElement | null;
}

/**
 * O comportamento de um diálogo aberto: foco no painel (ou em `[data-autofocus]`), preso nele e
 * devolvido a quem abriu, Esc fecha (só o de cima, se houver vários) e a rolagem do fundo travada.
 * É o que o `Modal` usa; a gaveta do Treino (#249), que tem o próprio véu e arrasta, usa o mesmo.
 */
export function useModalBehavior({
  open,
  onClose,
  panelRef,
  initialFocus = 'first',
  returnFocus,
}: ModalBehavior) {
  const onCloseRef = useRef(onClose);
  const returnRef = useRef(returnFocus);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
    returnRef.current = returnFocus;
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const autofocus = panel?.querySelector<HTMLElement>('[data-autofocus]');
    const first =
      initialFocus === 'first' ? panel?.querySelector<HTMLElement>(FOCUSABLE) : undefined;
    (autofocus ?? first ?? panel)?.focus();

    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const token = Symbol('modal');
    openStack.push(token);

    const onKeyDown = (event: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== token) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const at = openStack.indexOf(token);
      if (at >= 0) openStack.splice(at, 1);
      document.body.style.overflow = overflow;
      const back = returnRef.current?.();
      (back?.isConnected ? back : previous)?.focus();
    };
  }, [open, initialFocus, panelRef]);
}
