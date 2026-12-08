import { Link } from 'react-router';

import type { SessionStorage } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { STORAGE_ICONS } from './storage';
import styles from './StorageMark.module.css';

interface MarkProps {
  storage: SessionStorage;
  /** `label`: ícone + texto curto (o PC); `icon`: só o ícone, com o texto para leitores de tela. */
  variant?: 'label' | 'icon';
  className?: string;
}

/**
 * Onde a música está (#174): marca discreta, sem cor de alerta; "Enviando" e "Baixando" em tinta
 * cheia. Não é controle: o texto fica sempre no DOM (nada depende de hover).
 */
export function StorageMark({ storage, variant = 'label', className }: MarkProps) {
  const text = strings.cloud.storage[storage];
  return (
    <span
      className={cx(styles.mark, styles[storage], className)}
      data-storage={storage}
      title={variant === 'icon' ? text.long : undefined}
    >
      <Icon name={STORAGE_ICONS[storage]} size={18} />
      {variant === 'label' ? (
        <span className={styles.text}>{text.short}</span>
      ) : (
        <span className={styles.visuallyHidden}>{text.long}</span>
      )}
    </span>
  );
}

/** No mixer: a marca leva ao Armazenamento na nuvem (alvo de 44 px). */
export function StorageLink({ storage, variant = 'label', className }: MarkProps) {
  const text = strings.cloud.storage[storage];
  return (
    <Link
      to="/nuvem"
      className={cx(styles.link, className)}
      aria-label={strings.cloud.storageLink(text.long)}
    >
      <StorageMark storage={storage} variant={variant} />
    </Link>
  );
}
