import { useId, type ReactNode } from 'react';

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

/*
 * As quatro análises do resultado da Prática (#296, escolhidas no protótipo em 18/12), na mesma
 * gramática: forma em papel, contorno grosso, um detalhe em laranja e a moldura quando aberta.
 */

const CLOCK = <circle cx="16" cy="16" r="12.4" />;

/** Tempo: o relógio. O risco no alto é o clique; o ponteiro aponta onde a batida caiu. */
export function ClockEmblem({ active = false, ...props }: EmblemProps) {
  return (
    <EmblemSvg active={active} {...props}>
      {active && <circle className={styles.shift} cx="16" cy="16" r="12.4" transform={SHIFT} />}
      <g className={styles.paper}>{CLOCK}</g>
      <rect className={styles.solid} x="15" y="3.6" width="2" height="5.4" />
      <path className={styles.line} d="M16 16L19.6 8.6" strokeWidth="2" />
      <circle className={styles.accent} cx="20" cy="8.4" r="2.7" />
      <circle className={styles.solid} cx="16" cy="16" r="1.7" />
      <g className={styles.line} strokeWidth="2.6">
        {CLOCK}
      </g>
    </EmblemSvg>
  );
}

/** Mãos: duas rodas que se cruzam, R e L; o miolo é onde uma mão escapa da outra. */
export function HandsEmblem({ active = false, ...props }: EmblemProps) {
  const clip = useId();
  const both = (
    <>
      <circle cx="11.2" cy="16" r="8.6" />
      <circle cx="20.8" cy="16" r="8.6" />
    </>
  );
  return (
    <EmblemSvg active={active} {...props}>
      <clipPath id={clip}>
        <circle cx="11.2" cy="16" r="8.6" />
      </clipPath>
      {active && (
        <g className={styles.shift} transform={SHIFT}>
          {both}
        </g>
      )}
      <g className={styles.paper}>{both}</g>
      <circle className={styles.accent} cx="20.8" cy="16" r="8.6" clipPath={`url(#${clip})`} />
      <g className={styles.line} strokeWidth="1.4">
        {both}
      </g>
      <text className={styles.glyphText} x="8.2" y="19.6" fontSize="10">
        R
      </text>
      <text className={styles.glyphText} x="24" y="19.6" fontSize="10">
        L
      </text>
      <g className={styles.line} strokeWidth="2.6">
        {both}
      </g>
    </EmblemSvg>
  );
}

const PAGE = 'M3 5H29V27H3Z';

/** Dinâmica: o ff da partitura; o segundo f acende em laranja. */
export function DynamicsEmblem({ active = false, ...props }: EmblemProps) {
  return (
    <EmblemSvg active={active} {...props}>
      {active && <path className={styles.shift} d={PAGE} transform={SHIFT} />}
      <path className={styles.paper} d={PAGE} />
      <text className={styles.glyphText} x="12" y="22.4" fontSize="19">
        f
      </text>
      <text className={cx(styles.glyphText, styles.accent)} x="20.6" y="22.4" fontSize="19">
        f
      </text>
      <path className={styles.line} d={PAGE} strokeWidth="2.6" />
    </EmblemSvg>
  );
}

const SQUARE = 'M4 4H28V28H4Z';

/** Notas: a grade 2×2 das casas, força em cima e tempo embaixo; a casa laranja é a que errou. */
export function GridEmblem({ active = false, ...props }: EmblemProps) {
  return (
    <EmblemSvg active={active} {...props}>
      {active && <path className={styles.shift} d={SQUARE} transform={SHIFT} />}
      <path className={styles.paper} d={SQUARE} />
      <path className={styles.accent} d="M16 4H28V16H16Z" />
      <path className={styles.line} d="M16 4V28M4 16H28" strokeWidth="1.6" />
      <path className={styles.line} d={SQUARE} strokeWidth="2.6" />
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
