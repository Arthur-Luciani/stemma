import type { HTMLAttributes, ReactNode } from 'react';

import { cx } from './cx';
import styles from './Frame.module.css';

interface FrameProps extends HTMLAttributes<HTMLDivElement> {
  /** `bad`: moldura vermelha (tela de falha). */
  tone?: 'offset' | 'bad';
  children: ReactNode;
}

/**
 * Moldura deslocada do Impresso: cartão de papel com borda de tinta e um bloco laranja 6px
 * para baixo e para a direita. Só no elemento principal da tela (visor, cartão da música).
 */
export function Frame({ tone = 'offset', className, children, ...rest }: FrameProps) {
  return (
    <div className={cx(styles.frame, tone === 'bad' && styles.bad, className)} {...rest}>
      {children}
    </div>
  );
}
