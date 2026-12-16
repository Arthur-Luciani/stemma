import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { usePresence } from '../../ui/usePresence';
import { TRAINING_SHORTCUTS_ATTR } from '../mixer/shortcuts';
import styles from './TrainingDialogs.module.css';
import { TrainingButton } from './TrainingButton';
import { TrainingPanel } from './TrainingPanel';
import { useTrainingSummary } from './useTraining';

interface TrainingProps {
  session: Session;
  engine: AudioEngine | null;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /**
   * PC: a borda de cima do que a janelinha não pode tocar (o rodapé de atalhos), em px da janela.
   * Com ela, a janelinha nunca passa dali: o que não couber rola dentro dela.
   */
  limit?: () => number | null;
}

/** Folga entre a janelinha aberta e o rodapé de atalhos (no protótipo, ~17 px). */
const LIMIT_GAP = 16;
/** Piso da altura da janelinha: abaixo disso ela rola, mas ainda mostra a velocidade. */
const MIN_ROOM = 200;
/** A janelinha tem 720 px, em duas colunas (#249); numa janela estreita desliza para a esquerda. */
const POPOVER_WIDTH = 720;
/** Folga até as bordas da tela. */
const SIDE_GAP = 24;

/** PC: o botão Treino na faixa do transporte e a janelinha ancorada nele. */
export function TrainingPopover({ session, engine, open, onOpen, onClose, limit }: TrainingProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  const [place, setPlace] = useState<{ width: number; shift: number } | null>(null);
  const summary = useTrainingSummary(session, engine);
  const { mounted, closing } = usePresence(open, popover);

  // A altura máxima vai do topo da janelinha até o rodapé de atalhos, menos a folga.
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = popover.current?.getBoundingClientRect();
      const bottom = limit?.() ?? null;
      const anchor = wrapper.current?.getBoundingClientRect();
      if (anchor) {
        // Janela estreita: a janelinha desliza para a esquerda até caber (sem passar da borda
        // esquerda); só se a tela for menor que ela, encolhe.
        const width = Math.min(POPOVER_WIDTH, window.innerWidth - 2 * SIDE_GAP);
        const left = Math.min(anchor.left, window.innerWidth - SIDE_GAP - width);
        setPlace({ width, shift: Math.max(0, anchor.left - Math.max(left, SIDE_GAP)) });
      }
      if (!rect || bottom === null) {
        setRoom(null);
        return;
      }
      setRoom(Math.max(MIN_ROOM, bottom - rect.top - LIMIT_GAP));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
    };
  }, [open, limit]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // O Esc é só da janelinha: não chega aos atalhos do mixer.
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  return (
    <div ref={wrapper} className={styles.anchor}>
      <TrainingButton
        variant="pc"
        summary={summary}
        open={open}
        onClick={open ? onClose : onOpen}
      />
      {mounted && (
        <div
          ref={popover}
          className={styles.popover}
          data-state={closing ? 'closing' : 'open'}
          role="dialog"
          aria-label={strings.training.panelTitle}
          {...{ [TRAINING_SHORTCUTS_ATTR]: '' }}
          style={{
            ...(room === null ? null : { maxHeight: room }),
            ...(place === null ? null : { width: place.width, left: -place.shift }),
          }}
        >
          <div className={styles.head}>
            <h2 className={styles.title}>{strings.training.panelTitle}</h2>
            <button type="button" className={styles.close} onClick={onClose}>
              {strings.training.close} <kbd className={styles.kbd}>V</kbd>
            </button>
          </div>
          <TrainingPanel session={session} engine={engine} open desktop />
        </div>
      )}
    </div>
  );
}
