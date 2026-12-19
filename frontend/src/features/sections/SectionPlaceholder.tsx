import type { ReactNode } from 'react';

import styles from './SectionPlaceholder.module.css';

interface SectionPlaceholderProps {
  title: string;
  emptyTitle: string;
  emptyBody: string;
  emblem: ReactNode;
}

/**
 * Seção que ainda não tem conteúdo (ADR 0038): o título e um cartão tracejado dizendo o que vem,
 * sem botão que leve a lugar nenhum.
 */
export function SectionPlaceholder({
  title,
  emptyTitle,
  emptyBody,
  emblem,
}: SectionPlaceholderProps) {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{title}</h1>
      <div className={styles.card}>
        {emblem}
        <p className={styles.cardTitle}>{emptyTitle}</p>
        <p className={styles.body}>{emptyBody}</p>
      </div>
    </div>
  );
}
