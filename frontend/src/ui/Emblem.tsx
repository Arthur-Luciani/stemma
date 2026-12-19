import type { ReactNode } from 'react';

import { cx } from './cx';
import styles from './Emblem.module.css';

interface EmblemProps {
  /** Aceso (aba ativa): selo laranja e moldura deslocada. */
  active?: boolean;
  size?: number;
  className?: string;
}

/** Desloca a moldura (em unidades do viewBox 32): a sombra dura do Adicionar, em pequeno. */
const SHIFT = 'translate(1.8 1.8)';

function EmblemSvg({
  active = false,
  size = 30,
  className,
  children,
}: EmblemProps & { children: ReactNode }) {
  return (
    <svg
      className={cx(styles.emblem, active && styles.active, className)}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Músicas (ADR 0038): o vinil com selo, sulcos em tinta. Círculo. */
export function VinylEmblem({ active = false, ...props }: EmblemProps) {
  return (
    <EmblemSvg active={active} {...props}>
      {active && <circle className={styles.shift} cx="16" cy="16" r="12.4" transform={SHIFT} />}
      <circle className={styles.paper} cx="16" cy="16" r="12.4" />
      <circle className={styles.line} cx="16" cy="16" r="9.6" strokeWidth="1.2" />
      <circle className={styles.line} cx="16" cy="16" r="7.4" strokeWidth="1.2" />
      <circle className={styles.accent} cx="16" cy="16" r="4.6" />
      <circle className={styles.paper} cx="16" cy="16" r="1.3" />
      <circle className={styles.line} cx="16" cy="16" r="12.4" strokeWidth="2.6" />
    </EmblemSvg>
  );
}

const SHEET = 'M6 3H26V29H6Z';

/** Partituras (ADR 0038): a folha com a pauta em faixas e duas notas. Retângulo. */
export function SheetEmblem({ active = false, ...props }: EmblemProps) {
  return (
    <EmblemSvg active={active} {...props}>
      {active && <path className={styles.shift} d={SHEET} transform={SHIFT} />}
      <path className={styles.paper} d={SHEET} />
      <path className={styles.line} d="M6 10H26M6 14.5H26M6 19H26M6 23.5H26" strokeWidth="1.4" />
      <circle className={styles.accent} cx="12.5" cy="14.5" r="2.9" />
      <circle className={styles.solid} cx="19.5" cy="19" r="2.9" />
      <path className={styles.line} d="M15.4 14.5V6M22.4 19V8.5" strokeWidth="1.8" />
      <path className={styles.line} d={SHEET} strokeWidth="2.6" />
    </EmblemSvg>
  );
}

const TRIANGLE = 'M16 3L29 28H3Z';

/** Prática (ADR 0038): o metrônomo em triângulo, com o pêndulo marcando o tempo. */
export function MetronomeEmblem({ active = false, ...props }: EmblemProps) {
  return (
    <EmblemSvg active={active} {...props}>
      {active && <path className={styles.shift} d={TRIANGLE} transform={SHIFT} />}
      <path className={styles.paper} d={TRIANGLE} />
      <path className={styles.line} d="M16 24L21.5 9" strokeWidth="2" />
      <rect
        className={styles.accent}
        x="16.6"
        y="13.9"
        width="4.8"
        height="3.8"
        transform="rotate(20 19 15.8)"
      />
      <path className={styles.line} d="M8.5 24H23.5" strokeWidth="1.6" />
      <path className={styles.line} d={TRIANGLE} strokeWidth="2.6" />
    </EmblemSvg>
  );
}

interface GlyphProps {
  size?: number;
  className?: string;
}

function GlyphSvg({ size = 24, className, children }: GlyphProps & { children: ReactNode }) {
  return (
    <svg
      className={cx(styles.glyph, className)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      strokeWidth="2.4"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Sobre o Stemma (#287): o "i" num quadrado de cantos vivos, no estilo dos emblemas. */
export function InfoGlyph(props: GlyphProps) {
  return (
    <GlyphSvg {...props}>
      <rect x="3" y="3" width="18" height="18" />
      <path d="M12 11V17M12 7V8.5" />
    </GlyphSvg>
  );
}

/** Avisos do processamento (#287): o sino em contorno, de lados retos e canto vivo. */
export function BellGlyph(props: GlyphProps) {
  return (
    <GlyphSvg {...props}>
      <path d="M6.5 17V10.5L9 6H15L17.5 10.5V17" />
      <path d="M4 17H20M12 3V6M10 20.5H14" />
    </GlyphSvg>
  );
}
