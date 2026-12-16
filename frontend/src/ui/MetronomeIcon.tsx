interface MetronomeIconProps {
  size?: number;
  className?: string;
}

/**
 * O metrônomo do Treino (#249): o ícone do puxador, da tecla Clique e do botão do PC. Traço de
 * `currentColor`, ponta quadrada, como os outros ícones do design "Impresso" (24×24).
 */
export function MetronomeIcon({ size = 24, className }: MetronomeIconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M7.5 21.5L10 3h4l2.5 18.5z" />
      <path d="M12 17.5L15.5 8" />
      <path d="M14 7.2h3.4v3.2H14z" fill="currentColor" />
    </svg>
  );
}
