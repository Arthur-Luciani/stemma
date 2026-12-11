import { forwardRef } from 'react';

import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import styles from './TrainingButton.module.css';

interface TrainingButtonProps {
  /** O resumo do que está ativo ("132 BPM"); `null` com tudo no original. */
  summary: string | null;
  open?: boolean;
  /** Celular: 48 px, em cima do transporte; PC: na faixa do transporte. */
  variant: 'simple' | 'pc';
  onClick: () => void;
  className?: string;
}

/** O botão Treino (#212): único elemento novo da tela principal; abre o painel. */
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
        <Icon name="speed" />
        <span className={styles.text}>
          {summary && <span className={styles.small}>{strings.training.button}</span>}
          <span>{text}</span>
        </span>
      </button>
    );
  },
);
