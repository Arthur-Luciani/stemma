import { forwardRef } from 'react';

import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { MetronomeIcon } from '../../ui/MetronomeIcon';
import styles from './TrainingButton.module.css';

interface TrainingButtonProps {
  /** O resumo do que está ativo ("132 BPM"); `null` com tudo no original. */
  summary: string | null;
  open?: boolean;
  /** PC: na faixa do transporte (o celular tem o `TrainingHandle`, #229). */
  variant: 'pc';
  onClick: () => void;
  className?: string;
}

/** O botão Treino do PC (#212): na faixa do transporte; abre a janelinha. */
export const TrainingButton = forwardRef<HTMLButtonElement, TrainingButtonProps>(
  function TrainingButton({ summary, open = false, variant, onClick, className }, ref) {
    const text = summary ?? strings.training.button;
    return (
      <button
        ref={ref}
        type="button"
        className={cx(styles.button, styles[variant], summary && styles.on, className)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={strings.training.buttonAria(summary)}
        onClick={onClick}
      >
        <MetronomeIcon size={22} />
        <span className={styles.text}>
          {summary && <span className={styles.small}>{strings.training.button}</span>}
          <span>{text}</span>
        </span>
      </button>
    );
  },
);
