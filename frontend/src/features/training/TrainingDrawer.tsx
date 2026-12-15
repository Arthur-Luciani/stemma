import { useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { MetronomeIcon } from '../../ui/MetronomeIcon';
import { useModalBehavior } from '../../ui/useModalBehavior';
import { usePresence } from '../../ui/usePresence';
import { Seal } from './Seal';
import { TrainingPanel } from './TrainingPanel';
import { TrainingDragContext, useDragGesture, useTrainingDragState } from './trainingDrag';
import styles from './TrainingDrawer.module.css';
import { useHandleSummary } from './useTraining';

interface TrainingDrawerProps {
  session: Session;
  engine: AudioEngine | null;
  /** `?treino=1` está na URL. */
  open: boolean;
  onClose: () => void;
}

/**
 * A gaveta do Treino no celular (#229, #249): uma só, da tela da música, aberta pelo puxador de
 * qualquer vista. Sobe de baixo; o dedo a puxa pelo puxador (e a empurra de volta pela alça de
 * cima). Enquanto o dedo arrasta, a posição vai direto ao elemento (nada no React a cada
 * movimento) e a gaveta fica montada mesmo com a URL fechada; ao soltar, anima dali para onde
 * decidiu (abrir passa de 38% ou sobe rápido; fechar, desce 28% ou desce rápido).
 *
 * Aberta, comporta-se como um diálogo: o foco vai para "Fechar" e volta ao puxador, Esc fecha,
 * a rolagem do fundo fica travada.
 */
export function TrainingDrawer({ session, engine, open, onClose }: TrainingDrawerProps) {
  const drag = useContext(TrainingDragContext);
  const { dragging, intent } = useTrainingDragState(drag);
  // O que o dedo decidiu manda até a URL alcançar (o back do Android é assíncrono).
  const wanted = intent === null ? open : intent === 'open';
  const visible = dragging || wanted;
  const panel = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const summary = useHandleSummary(session, engine);
  const { mounted, closing } = usePresence(visible, panel);

  // A decisão do dedo vira URL; quando a URL concorda, o canal larga o comando.
  useEffect(() => {
    if (drag && intent !== null && open === (intent === 'open')) drag.settle();
  }, [drag, intent, open]);

  useModalBehavior({
    open: open && !closing,
    onClose,
    panelRef: panel,
    initialFocus: 'panel',
    returnFocus: () => drag?.handle ?? null,
  });

  // Posição e véu seguem o dedo por imperativo; ao soltar, a animação parte dali (`--from`).
  useLayoutEffect(() => {
    if (!drag || !mounted) return;
    const stopMove = drag.onMove((offset, height) => {
      const el = panel.current;
      // Só o dedo manda na posição; fora do arrasto, quem anima é o CSS.
      if (!el || !drag.dragging) return;
      el.style.transform = `translateY(${String(offset)}px)`;
      if (scrim.current) scrim.current.style.opacity = String(height > 0 ? 1 - offset / height : 0);
    });
    const stopRelease = drag.onRelease((offset) => {
      const el = panel.current;
      if (!el) return;
      const height = el.offsetHeight;
      el.style.setProperty('--from', `${String(offset)}px`);
      layer.current?.style.setProperty(
        '--from-op',
        String(height > 0 ? Math.min(Math.max(1 - offset / height, 0), 1) : 0),
      );
      el.style.removeProperty('transform');
      scrim.current?.style.removeProperty('opacity');
    });
    return () => {
      stopMove();
      stopRelease();
    };
  }, [drag, mounted]);

  // A altura da gaveta é do conteúdo (até o teto do CSS): o canal precisa dela para decidir.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!drag || !el) return;
    drag.setHeight(el.offsetHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      drag.setHeight(el.offsetHeight);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [drag, mounted]);

  // Arrastar a alça para baixo fecha; soltar antes do limite volta a abrir (a animação sai do CSS).
  const { handlers, wasDrag } = useDragGesture(
    drag,
    'sheet',
    () => panel.current?.getBoundingClientRect().top ?? 0,
    (result) => {
      if (result === 'close') onClose();
    },
  );

  if (!mounted) return null;

  return createPortal(
    <div
      ref={layer}
      className={styles.layer}
      data-state={closing ? 'closing' : 'open'}
      data-drag={dragging ? 'active' : undefined}
    >
      <div
        ref={scrim}
        className={styles.scrim}
        aria-hidden="true"
        data-testid="modal-scrim"
        onClick={onClose}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal={open}
        aria-label={strings.training.panelTitle}
        tabIndex={-1}
        className={styles.panel}
        onAnimationEnd={(event) => {
          // A partida do arrasto (`--from`) só vale para a animação que acabou de soltar.
          if (event.target !== event.currentTarget) return;
          event.currentTarget.style.removeProperty('--from');
          layer.current?.style.removeProperty('--from-op');
        }}
      >
        <div className={styles.grab} {...handlers}>
          <span className={styles.bar} aria-hidden="true" />
          <span className={styles.row}>
            <span className={styles.tile} aria-hidden="true">
              <MetronomeIcon size={22} />
            </span>
            <h2 className={styles.title}>{strings.training.panelTitle}</h2>
            <Seal summary={summary} className={styles.seal} />
            <button
              type="button"
              className={styles.close}
              aria-label={strings.training.closeAria}
              data-autofocus=""
              onClick={(event) => {
                // O click que vem depois de arrastar a alça já foi decidido ao soltar.
                if (wasDrag()) {
                  event.preventDefault();
                  return;
                }
                onClose();
              }}
            >
              {strings.training.close}
            </button>
          </span>
        </div>
        <div className={styles.content}>
          <TrainingPanel session={session} engine={engine} open desktop={false} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
