import type { ReactNode } from 'react';

import { strings } from '../strings';
import styles from './BottomSheet.module.css';
import { cx } from './cx';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { useIsLandscape } from './useMediaQuery';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  /** Ocupa a altura toda até o topo (ex.: sheet de processamento). */
  tall?: boolean;
}

/**
 * Gaveta do celular: sobe de baixo, com a alça. Deitado (#84), vira um painel lateral à direita,
 * na altura toda, com ✕ no lugar da alça. É o mesmo componente: girar com ela aberta não fecha.
 */
export function BottomSheet({ open, onClose, label, children, tall }: BottomSheetProps) {
  // Só deitado: em pé o ✕ não existe (nem para o foco preso do Modal).
  const landscape = useIsLandscape();
  return (
    <Modal
      open={open}
      onClose={onClose}
      label={label}
      initialFocus="panel"
      layerClassName={styles.layer}
      panelClassName={cx(styles.panel, tall && styles.tall)}
    >
      <div className={styles.handle} aria-hidden="true" />
      {landscape && (
        <button
          type="button"
          className={styles.close}
          aria-label={strings.common.close}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      )}
      <div className={styles.content}>{children}</div>
    </Modal>
  );
}

interface SheetActionProps {
  icon: string;
  label: string;
  onSelect: () => void;
  destructive?: boolean;
}

/** Item de ação de 52px dentro de um BottomSheet (equivalente ao Menu no celular). */
export function SheetAction({ icon, label, onSelect, destructive }: SheetActionProps) {
  return (
    <button
      type="button"
      className={cx(styles.action, destructive && styles.destructive)}
      onClick={onSelect}
    >
      <Icon name={icon} className={styles.actionIcon} />
      {label}
    </button>
  );
}
