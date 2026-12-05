import type { ReactNode } from 'react';

import { cx } from './cx';
import styles from './Dialog.module.css';
import { Modal } from './Modal';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  /** Linha abaixo do título (ex.: o intervalo do trecho). */
  subtitle?: string;
  /** Botões do rodapé, alinhados à direita. */
  actions: ReactNode;
  /** `top`: no alto da tela, para o teclado do celular não cobrir o campo. */
  placement?: 'center' | 'top';
}

/** Dialog centralizado (raised, raio 18), usado para confirmações e formulários curtos. */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  actions,
  placement = 'center',
}: DialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      label={title}
      layerClassName={cx(styles.layer, placement === 'top' && styles.top)}
      panelClassName={styles.panel}
    >
      <div className={styles.head}>
        <h2 className={styles.title}>{title}</h2>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {children && <div className={styles.body}>{children}</div>}
      <div className={styles.actions}>{actions}</div>
    </Modal>
  );
}
