import type { CSSProperties } from 'react';

import styles from './Cascade.module.css';

/** Linhas além desta entram juntas com a última: a cascata não passa de ~300 ms. */
const CASCADE_MAX = 8;

/** Classe da linha que entra em cascata (`Cascade.module.css`). */
export const cascadeItem = styles.item;

/** A posição da linha na cascata (valor dinâmico, por isso em `style`). */
export function cascadeStyle(index: number): CSSProperties {
  return { '--i': Math.min(index, CASCADE_MAX) } as CSSProperties;
}
