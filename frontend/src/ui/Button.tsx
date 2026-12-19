import { forwardRef, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

import styles from './Button.module.css';
import { cx } from './cx';
import { Icon } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'destructive';
export type ButtonSize = 'md' | 'sm' | 'lg';

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Nome do Material Symbols ou um ícone desenhado do app (ex.: `InfoGlyph`). */
  icon?: string | ReactElement;
  /** Botão só com ícone (44×44): `label` vira o `aria-label`. */
  iconOnly?: boolean;
  label?: string;
  block?: boolean;
  /** Moldura deslocada (laranja): só no elemento principal da tela. */
  framed?: boolean;
  /** Em andamento (conferindo, fazendo backup): o ícone gira e o botão marca `aria-busy`. */
  busy?: boolean;
  className?: string;
  children?: ReactNode;
}

function classes({
  variant = 'secondary',
  size = 'md',
  iconOnly,
  block,
  framed,
  className,
}: CommonProps) {
  return cx(
    styles.button,
    styles[variant],
    styles[size],
    iconOnly && styles.iconOnly,
    block && styles.block,
    framed && styles.framed,
    className,
  );
}

function content({ icon, iconOnly, label, children, busy }: CommonProps) {
  return (
    <>
      {typeof icon === 'string' ? (
        <Icon name={icon} size={iconOnly ? 22 : 20} className={busy ? styles.spin : undefined} />
      ) : (
        icon
      )}
      {iconOnly ? null : (children ?? label)}
    </>
  );
}

type ButtonProps = CommonProps & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;

/**
 * Variantes do Impresso: `primary` (tinta cheia, uma por tela), `secondary` (papel + borda de
 * tinta), `ghost`, `danger` (borda bad) e `destructive` (fundo bad, confirmação de exclusão).
 * `framed` põe a moldura deslocada.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant,
    size,
    icon,
    iconOnly,
    label,
    block,
    framed,
    busy,
    className,
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  const common = { variant, size, icon, iconOnly, label, block, framed, busy, className, children };
  return (
    <button
      ref={ref}
      type={type}
      className={classes(common)}
      aria-label={iconOnly ? label : rest['aria-label']}
      aria-busy={busy || undefined}
      data-busy={busy || undefined}
      title={iconOnly ? label : rest.title}
      {...rest}
    >
      {content(common)}
    </button>
  );
});

type ButtonLinkProps = CommonProps & Omit<LinkProps, 'children' | 'className'>;

/** Mesmo visual do `Button`, mas navega (é um `<a>`). */
export function ButtonLink({
  variant,
  size,
  icon,
  iconOnly,
  label,
  block,
  framed,
  className,
  children,
  ...rest
}: ButtonLinkProps) {
  const common = { variant, size, icon, iconOnly, label, block, framed, className, children };
  return (
    <Link
      className={classes(common)}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      {...rest}
    >
      {content(common)}
    </Link>
  );
}
