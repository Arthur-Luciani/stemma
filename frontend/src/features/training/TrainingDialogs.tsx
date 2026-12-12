import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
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
/** Largura mínima da janelinha (uma coluna) e folga até a borda direita da tela. */
const MIN_WIDTH = 340;
const SIDE_GAP = 24;

/** Celular: o painel Treino é uma gaveta de baixo; o puxador (`TrainingHandle`) a abre. */
export function TrainingSheet({
  session,
  engine,
  open,
  onClose,
}: Omit<TrainingProps, 'onOpen' | 'limit'>) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      label={strings.training.panelTitle}
      dismissLabel={strings.training.closeAria}
    >
      <div className={styles.head}>
        <h2 className={styles.title}>{strings.training.panelTitle}</h2>
        <button type="button" className={styles.close} onClick={onClose}>
          {strings.training.close}
        </button>
      </div>
      <TrainingPanel session={session} engine={engine} open={open} desktop={false} />
    </BottomSheet>
  );
}

/** PC: o botão Treino na faixa do transporte e a janelinha ancorada nele. */
export function TrainingPopover({ session, engine, open, onOpen, onClose, limit }: TrainingProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const summary = useTrainingSummary(session, engine);
  const { mounted, closing } = usePresence(open, popover);

  // A altura máxima vai do topo da janelinha até o rodapé de atalhos, menos a folga.
  useLayoutEffect(() => {
    if (!open || !limit) return;
    const measure = () => {
      const rect = popover.current?.getBoundingClientRect();
      const bottom = limit();
      if (!rect || bottom === null) {
        setRoom(null);
        setWidth(null);
        return;
      }
      setRoom(Math.max(MIN_ROOM, bottom - rect.top - LIMIT_GAP));
      // Janela estreita: a janelinha não passa da borda direita da tela.
      setWidth(Math.max(MIN_WIDTH, window.innerWidth - rect.left - SIDE_GAP));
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
          style={room === null || width === null ? undefined : { maxHeight: room, maxWidth: width }}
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
