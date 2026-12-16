import { useEffect, type RefObject } from 'react';

import type { AudioEngine } from '../../audio/AudioEngine';

/** A classe (do CSS Module) que acende a tecla da batida de agora. */
type Lit = string;

/**
 * Acende, a cada batida, a tecla `i` do grupo `group` (#249): um quadro de animação por vez,
 * **fora do React** (nada re-renderiza a 60 fps; só se mexe na classe quando a batida muda).
 * Com o clique desligado, sem batidas ou parado, nenhuma acende. A tecla acende na hora e apaga
 * em `--dur-fade` (a transição está no CSS).
 */
export function useBeatLights(
  engine: AudioEngine | null,
  group: RefObject<HTMLElement | null>,
  lit: Lit,
  enabled: boolean,
): void {
  useEffect(() => {
    const root = group.current;
    if (!engine || !root || !enabled) return;
    let frame = 0;
    let current: number | null = null;
    const keys = Array.from(root.children);
    const show = (slot: number | null) => {
      if (slot === current) return;
      current = slot;
      keys.forEach((key, index) => {
        key.classList.toggle(lit, index === slot);
      });
    };
    const tick = () => {
      show(engine.clickSettings.enabled ? engine.beatSlot() : null);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      show(null);
    };
  }, [engine, group, lit, enabled]);
}
