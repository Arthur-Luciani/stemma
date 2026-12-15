import { useEffect, useRef } from 'react';

import type { Stem } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { STEMS } from '../../audio/stems';
import { NUDGE_S } from './sections';

/** Passo do −5 s / +5 s. */
export const SKIP_S = 5;

/** Avança/volta `delta` s a partir da posição atual. */
export function skip(engine: AudioEngine, delta: number): void {
  engine.seek(engine.getPosition() + delta);
}

export type ShortcutAction =
  | { type: 'toggle' }
  | { type: 'skip'; delta: number }
  | { type: 'mute'; stem: Stem }
  | { type: 'solo'; stem: Stem }
  | { type: 'markStart' }
  | { type: 'markEnd' }
  | { type: 'fine'; delta: number }
  | { type: 'cancel' }
  | { type: 'nextPreset' }
  | { type: 'nextSection' }
  | { type: 'loop' }
  | { type: 'resetSpeed' }
  | { type: 'training' }
  | { type: 'click' }
  /** `repeat`: a tecla segurada (o 1º passo sai sem `repeat`); a repetição para no 100% (#249). */
  | { type: 'speedStep'; direction: 1 | -1; repeat?: boolean };

/** As ações do Treino: valem também com o foco dentro da janelinha do Treino (#215). */
export function isTrainingAction(action: ShortcutAction): boolean {
  return (
    action.type === 'training' ||
    action.type === 'click' ||
    action.type === 'speedStep' ||
    action.type === 'resetSpeed'
  );
}

/** A janelinha do Treino marca o diálogo com isto: as teclas do Treino passam por ele. */
export const TRAINING_SHORTCUTS_ATTR = 'data-training-shortcuts';

type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>;

/**
 * Atalhos do desktop: Espaço play · ← → 5 s · ⇧← ⇧→ 0,1 s (pausa) · 1–4 mute · ⇧1–4 solo ·
 * A começo aqui · B fim aqui · Esc cancela o trecho novo · P próximo preset · T próximo trecho ·
 * L liga/desliga o loop (#116, ADR 0027) · 0 volta a música ao andamento original (#212) ·
 * V abre/fecha o Treino · C liga/desliga o clique · [ ] diminuem/aumentam a velocidade (#215).
 * Usa `code` nos dígitos e letras: com Shift, `key` vira `!` (e muda com o layout do teclado).
 * `[` e `]` usam `key`: no ABNT2 o `code` dessas teclas é trocado (`[` está em BracketRight).
 */
export function keyToAction(event: KeyLike): ShortcutAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.code === 'Space') return { type: 'toggle' };
  if (event.key === 'ArrowLeft' && !event.shiftKey) return { type: 'skip', delta: -SKIP_S };
  if (event.key === 'ArrowRight' && !event.shiftKey) return { type: 'skip', delta: SKIP_S };
  if (event.key === 'ArrowLeft') return { type: 'fine', delta: -NUDGE_S };
  if (event.key === 'ArrowRight') return { type: 'fine', delta: NUDGE_S };
  if (event.key === 'Escape') return { type: 'cancel' };
  const digit = /^(?:Digit|Numpad)([1-4])$/.exec(event.code)?.[1];
  if (digit) {
    const stem = STEMS[Number(digit) - 1];
    if (stem) return { type: event.shiftKey ? 'solo' : 'mute', stem };
  }
  if (event.code === 'KeyA') return { type: 'markStart' };
  if (event.code === 'KeyB') return { type: 'markEnd' };
  if (event.code === 'KeyP') return { type: 'nextPreset' };
  if (event.code === 'KeyT') return { type: 'nextSection' };
  if (event.code === 'KeyL') return { type: 'loop' };
  if (event.code === 'KeyV') return { type: 'training' };
  if (event.code === 'KeyC') return { type: 'click' };
  if (event.key === '[') return { type: 'speedStep', direction: -1 };
  if (event.key === ']') return { type: 'speedStep', direction: 1 };
  if (event.code === 'Digit0' || event.code === 'Numpad0') return { type: 'resetSpeed' };
  return null;
}

/** Foco num campo de texto: as teclas são do campo, não do mixer. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset'].includes(target.type);
  }
  return false;
}

/** Controle que o Espaço já aciona: botão, rádio, link. */
export function isPressable(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('button, a[href], [role="button"], [role="radio"], [role="checkbox"]') !== null
  );
}

/**
 * Liga os atalhos na janela enquanto `enabled`. Sliders e grupos de rádio param a propagação
 * das setas, então elas mexem no controle focado e não no tempo.
 */
export function useMixerShortcuts(
  enabled: boolean,
  onAction: (action: ShortcutAction) => void,
): void {
  const handler = useRef(onAction);
  useEffect(() => {
    handler.current = onAction;
  }, [onAction]);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      const action = keyToAction(event);
      if (!action) return;
      // Dentro de um diálogo aberto (editar identidade, export), as teclas são dele; só a
      // janelinha do Treino deixa passar as teclas do Treino.
      const dialog =
        event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
      if (dialog && !(dialog.hasAttribute(TRAINING_SHORTCUTS_ATTR) && isTrainingAction(action))) {
        return;
      }
      // Espaço num botão (M, S, preset, Exportar) aciona o botão, como no resto da web.
      if (action.type === 'toggle' && isPressable(event.target)) return;
      // Segurar a tecla só repete o ±5 s e o ±0,1 s.
      if (
        event.repeat &&
        action.type !== 'skip' &&
        action.type !== 'fine' &&
        action.type !== 'speedStep'
      ) {
        return;
      }
      event.preventDefault();
      handler.current(action.type === 'speedStep' ? { ...action, repeat: event.repeat } : action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled]);
}
