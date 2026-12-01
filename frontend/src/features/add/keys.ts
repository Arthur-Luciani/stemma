import { isTypingTarget } from '../mixer/shortcuts';

export type PanelKey = { type: 'move'; index: number } | { type: 'separate' };

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & {
  target: EventTarget | null;
};

/**
 * Teclado do Adicionar no PC (#115): ↑↓ trocam o vídeo escolhido e Enter manda separar. Dentro de
 * um campo de texto (busca, artista, título) as teclas são do campo. Num resultado com foco, as
 * setas partem dele, e Enter escolhe esse resultado (se ainda não é o escolhido) ou separa. Enter
 * em outro botão ou link o aciona, como no resto da web.
 */
export function panelKey(
  event: KeyLike,
  { count, index }: { count: number; index: number | null },
): PanelKey | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isTypingTarget(event.target)) return null;
  const target = event.target instanceof Element ? event.target : null;
  const result = target?.closest<HTMLElement>('[data-result]');
  const focused = result ? Number(result.dataset.result) : null;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (count === 0) return null;
    const from = focused ?? index;
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const next = from === null ? 0 : Math.max(0, Math.min(count - 1, from + delta));
    return { type: 'move', index: next };
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    if (focused !== null && focused !== index) return { type: 'move', index: focused };
    if (index === null) return null;
    if (!result && target?.closest('button, a[href]')) return null;
    return { type: 'separate' };
  }
  return null;
}
