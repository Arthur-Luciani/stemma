import { useContext, useEffect, useRef } from 'react';

import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { MetronomeIcon } from '../../ui/MetronomeIcon';
import { Seal } from './Seal';
import styles from './TrainingHandle.module.css';
import { TRAINING_PARAM } from './training';
import { TrainingDragContext, useDragGesture } from './trainingDrag';
import { useHandleSummary } from './useTraining';

/** A setinha do puxador (16×10, traço de 3, como no protótipo). */
export function HandleChevron() {
  return (
    <svg
      className={styles.chevron}
      width="16"
      height="10"
      viewBox="0 0 16 10"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      <path d="M2 8L8 2L14 8" />
    </svg>
  );
}

/**
 * O puxador do Treino no celular (#229, #249): uma faixa de 56 px logo acima do transporte, em
 * todas as telas da música (Mixagem, Trechos e Presets). Alça, o ícone do metrônomo, "Treino" e o
 * que há dentro ("Velocidade · Clique · Subir aos poucos") ou, com o Treino ativo, o selo com o
 * resumo. Tocar abre a gaveta (`?treino=1`, o back do Android a fecha); arrastar para cima a
 * puxa com o dedo. Enter e Espaço também abrem.
 */
export function TrainingHandle({
  session,
  engine,
  className,
}: {
  session: Session;
  engine: AudioEngine | null;
  className?: string;
}) {
  const [training, openTraining] = useUrlParam(TRAINING_PARAM);
  const summary = useHandleSummary(session, engine);
  const drag = useContext(TrainingDragContext);
  const button = useRef<HTMLButtonElement>(null);

  // O canal precisa do puxador para devolver o foco a ele ao fechar a gaveta.
  useEffect(() => {
    const element = button.current;
    if (!drag || !element) return;
    drag.registerHandle(element);
    return () => {
      if (drag.handle === element) drag.registerHandle(null);
    };
  }, [drag]);

  const { handlers, wasDrag } = useDragGesture(
    drag,
    'handle',
    () => button.current?.getBoundingClientRect().top ?? 0,
    (result) => {
      if (result === 'open') openTraining('1');
    },
  );

  return (
    <button
      ref={button}
      type="button"
      className={cx(styles.handle, summary && styles.on, className)}
      aria-haspopup="dialog"
      aria-expanded={training !== null}
      aria-label={strings.training.handleAria(summary)}
      onClick={() => {
        // O click que vem depois de um arrasto já foi decidido ao soltar.
        if (wasDrag()) return;
        openTraining('1');
      }}
      {...handlers}
    >
      <span className={styles.bar} aria-hidden="true" />
      <span className={styles.row}>
        <span className={styles.tile} aria-hidden="true">
          <MetronomeIcon size={22} />
        </span>
        <span className={styles.text}>
          <span className={styles.title}>{strings.training.button}</span>
          <span className={styles.slot}>
            {summary === null && <span className={styles.sub}>{strings.training.handleIdle}</span>}
            <Seal summary={summary} className={styles.seal} />
          </span>
        </span>
        <HandleChevron />
      </span>
    </button>
  );
}
