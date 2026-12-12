import { useUrlParam } from '../../app/useUrlParam';
import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './TrainingHandle.module.css';
import { TRAINING_PARAM } from './training';
import { useHandleSummary } from './useTraining';

/** A setinha do puxador e da alça da gaveta (16×10, traço de 3, como no protótipo). */
export function HandleChevron({ direction }: { direction: 'up' | 'down' }) {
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
      <path d={direction === 'up' ? 'M2 8L8 2L14 8' : 'M2 2L8 8L14 2'} />
    </svg>
  );
}

/**
 * O puxador do Treino no celular (#229): uma faixa de 44 px logo acima do transporte, em todas as
 * telas da música (Mixagem, Trechos e Presets). Alça + setinha para cima; com o Treino ativo, o
 * resumo ("132 BPM · Clique", "100 → 135 BPM"). Abre a gaveta (`?treino=1`, o back do Android a
 * fecha); fica longe da borda de baixo para não brigar com os gestos do sistema. Sem arrastar.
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
  return (
    <button
      type="button"
      className={cx(styles.handle, summary && styles.on, className)}
      aria-haspopup="dialog"
      aria-expanded={training !== null}
      aria-label={strings.training.handleAria(summary)}
      onClick={() => {
        openTraining('1');
      }}
    >
      <span className={styles.bar} aria-hidden="true" />
      <span className={styles.row}>
        <HandleChevron direction="up" />
        <span className={summary ? styles.summary : styles.idle}>
          {summary ?? strings.training.button}
        </span>
      </span>
    </button>
  );
}
