import { ProgressBar } from '../../ui/ProgressBar';
import styles from './UsageMeter.module.css';

interface UsageMeterProps {
  label: string;
  /** Texto à direita (ex.: "1,5 GB de 2,0 GB"). */
  caption: string;
  /** 0–100; acima de 100 a barra enche e o tom avisa. */
  pct: number;
  tone?: 'accent' | 'good' | 'warn';
  /** `false` enquanto o valor não chegou: a barra espera vazia e cresce quando ele vier. */
  ready?: boolean;
}

/** Barra de uso com título e valor (#190): a mesma do Sobre e das telas da nuvem. */
export function UsageMeter({
  label,
  caption,
  pct,
  tone = 'accent',
  ready = true,
}: UsageMeterProps) {
  return (
    <div className={styles.meter}>
      <div className={styles.head}>
        <span className={styles.label}>{label}</span>
        <span className={styles.caption}>{caption}</span>
      </div>
      <ProgressBar key={String(ready)} value={pct} tone={tone} label={label} grow />
    </div>
  );
}
