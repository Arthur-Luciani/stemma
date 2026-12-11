import { useEffect, useRef } from 'react';

import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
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
}

/** Celular: o painel Treino é uma gaveta de baixo (o botão fica na tela do mixer). */
export function TrainingSheet({ session, engine, open, onClose }: Omit<TrainingProps, 'onOpen'>) {
  return (
    <BottomSheet open={open} onClose={onClose} label={strings.training.panelTitle}>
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
export function TrainingPopover({ session, engine, open, onOpen, onClose }: TrainingProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const summary = useTrainingSummary(session, engine);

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
      {open && (
        <div className={styles.popover} role="dialog" aria-label={strings.training.panelTitle}>
          <div className={styles.head}>
            <h2 className={styles.title}>{strings.training.panelTitle}</h2>
            <button type="button" className={styles.close} onClick={onClose}>
              {strings.training.close}
            </button>
          </div>
          <TrainingPanel session={session} engine={engine} open desktop />
        </div>
      )}
    </div>
  );
}
