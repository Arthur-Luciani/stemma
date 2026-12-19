import type { ReactNode } from 'react';

import type { RudimentFamily } from '../../api/types';
import { cx } from '../../ui/cx';
import styles from './FamilyEmblem.module.css';

interface Shape {
  /** A forma da família, desenhada três vezes: a sombra laranja, o papel e o contorno. */
  outline: (cls: string | undefined, shift?: boolean) => ReactNode;
  /** O detalhe na cor da família: o anel do rulo, as duas notas do diddle, os enfeites. */
  detail: ReactNode;
  tx: number;
  ty: number;
}

const SHIFT = 'translate(3 3)';

const SHAPES: Record<RudimentFamily, Shape> = {
  Rulos: {
    outline: (cls, shift) => (
      <circle className={cls} cx="19" cy="19" r="15" transform={shift ? SHIFT : undefined} />
    ),
    detail: <circle className={styles.ring} cx="19" cy="19" r="11" />,
    tx: 19,
    ty: 24,
  },
  Diddles: {
    outline: (cls, shift) => (
      <rect
        className={cls}
        x="4"
        y="4"
        width="30"
        height="30"
        transform={shift ? SHIFT : undefined}
      />
    ),
    detail: (
      <>
        <rect className={styles.detail} x="24" y="7" width="7" height="7" />
        <rect className={styles.detail} x="24" y="16" width="7" height="7" />
      </>
    ),
    tx: 15,
    ty: 26,
  },
  Flams: {
    outline: (cls, shift) => (
      <path className={cls} d="M21 4L36 34H6Z" transform={shift ? SHIFT : undefined} />
    ),
    detail: <circle className={styles.detail} cx="7.5" cy="8" r="3.5" />,
    tx: 21,
    ty: 30,
  },
  Drags: {
    outline: (cls, shift) => (
      <path className={cls} d="M20 3L36 19L20 35L4 19Z" transform={shift ? SHIFT : undefined} />
    ),
    detail: (
      <>
        <circle className={styles.detail} cx="5" cy="5" r="3" />
        <circle className={styles.detail} cx="12" cy="3.5" r="3" />
      </>
    ),
    tx: 20,
    ty: 24,
  },
};

const FAMILY_CLASS: Record<RudimentFamily, string | undefined> = {
  Rulos: styles.rulos,
  Diddles: styles.diddles,
  Flams: styles.flams,
  Drags: styles.drags,
};

/**
 * O emblema fixo de cada família, no estilo dos ícones das abas (ADR 0038): círculo nos rulos,
 * quadrado com duas notas nos diddles, triângulo com o enfeite nos flams, losango com dois enfeites
 * nos drags, com o número da PAS dentro. Não muda com a evolução: serve para achar o rudimento.
 * Aceso (já tocado), ganha a sombra laranja e a cor da família.
 */
export function FamilyEmblem({
  family,
  n,
  played = false,
  className,
}: {
  family: RudimentFamily;
  n: number;
  played?: boolean;
  className?: string;
}) {
  const s = SHAPES[family];
  return (
    <svg
      className={cx(styles.emblem, FAMILY_CLASS[family], played && styles.played, className)}
      width="44"
      height="44"
      viewBox="0 0 42 42"
      aria-hidden="true"
      focusable="false"
    >
      {played && s.outline(styles.shift, true)}
      {s.outline(styles.paper)}
      {s.detail}
      {s.outline(styles.line)}
      <text
        className={cx(styles.num, n >= 10 && styles.small)}
        x={s.tx}
        y={s.ty}
        textAnchor="middle"
      >
        {n}
      </text>
    </svg>
  );
}
