import { strings } from '../strings';
import { cx } from './cx';
import styles from './Logo.module.css';

/** Alturas das 4 barras (Voz, Bateria, Baixo, Outros) no quadro de 100: a marca do painel. */
const BARS = [46, 74, 58, 30] as const;

/** Marca do Stemma: quadrado de papel com borda de tinta e as 4 barras dos stems. */
export function LogoMark({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={cx(styles.mark, className)}
      aria-hidden="true"
    >
      <rect x="3" y="3" width="94" height="94" className={styles.frame} />
      {BARS.map((h, i) => (
        <rect
          key={i}
          x={15 + i * 19}
          y={88 - h}
          width="15"
          height={h}
          className={styles[`b${String(i)}`]}
        />
      ))}
    </svg>
  );
}

/** Marca + `stemma` em negrito itálico largo. */
export function Logo({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <span className={cx(styles.logo, className)}>
      <LogoMark size={size} />
      <span className={styles.wordmark}>{strings.app.name}</span>
    </span>
  );
}
