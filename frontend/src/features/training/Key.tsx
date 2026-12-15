import { forwardRef, type ButtonHTMLAttributes } from 'react';

import { cx } from '../../ui/cx';
import styles from './Key.module.css';

interface KeyProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** A tecla está "afundada": a escolha de agora (enche de tinta). */
  active?: boolean;
}

/**
 * A tecla do Treino (#249): caixa de papel com traço de tinta; ativa, enche de tinta; ao toque,
 * escurece com `--press-shade`. Alvo de 44 px no mínimo. Quem usa define a altura e o conteúdo.
 */
export const Key = forwardRef<HTMLButtonElement, KeyProps>(function Key(
  { active = false, className, children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={cx(styles.key, active && styles.on, className)}
      aria-pressed={active}
      {...rest}
    >
      {children}
    </button>
  );
});
