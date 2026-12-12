import type { ReactNode } from 'react';

import styles from './BottomSheet.module.css';
import { cx } from './cx';
import { Icon } from './Icon';
import { Modal } from './Modal';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  /** Ocupa a altura toda até o topo (ex.: sheet de processamento). */
  tall?: boolean;
  /** Com ele, a alça vira um botão de 44 px com a setinha para baixo que fecha a gaveta. */
  dismissLabel?: string;
}

/**
 * Gaveta do celular: sobe de baixo, com a alça.
 */
export function BottomSheet({
  open,
  onClose,
  label,
  children,
  tall,
  dismissLabel,
}: BottomSheetProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      label={label}
      initialFocus="panel"
      layerClassName={styles.layer}
      panelClassName={cx(styles.panel, tall && styles.tall)}
    >
      {dismissLabel ? (
        <button
          type="button"
          className={styles.dismiss}
          aria-label={dismissLabel}
          onClick={onClose}
        >
          <span className={styles.handleBar} />
          <svg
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
            <path d="M2 2L8 8L14 2" />
          </svg>
        </button>
      ) : (
        <div className={styles.handle} aria-hidden="true" />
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
