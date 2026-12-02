import { useRef, type KeyboardEvent, type ReactNode } from 'react';

import type { MixPreset } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { PresetBars } from './PresetBars';
import styles from './PresetKeys.module.css';
import { SIMPLE_PRESET_SLOTS } from './presets';

interface PresetKeysProps {
  /** Os presets das teclas (até 3), já escolhidos por `simplePresets`. */
  keys: readonly MixPreset[];
  /** Preset derivado do mix (`null` = Personalizado). */
  value: MixPreset | null;
  onChange: (preset: MixPreset) => void;
  /** Preset de onde veio o Personalizado: a tecla dele fica tracejada (Mixagem). */
  origin?: MixPreset | null;
  /**
   * "Ainda não" (#92): a música está processando. As teclas ficam tracejadas, com nome e
   * mini-barras apagadas, e sem ação (uma lista, não um grupo de rádio).
   */
  pending?: boolean;
  /**
   * `lg`: 92px (mixer A). `md`: 64px (Mixagem). `sm`: 52px em 2×2, nome numa linha (deitado,
   * #84), com a tecla `extra` ("Todos · N") no 4º lugar. `pc`: 60px numa linha, no cabeçalho do
   * mixer do PC (#116).
   */
  size?: 'lg' | 'md' | 'sm' | 'pc';
  /** Tecla que fecha a grade (deitado: "Todos · N"). Fica fora do grupo de rádio. */
  extra?: ReactNode;
  className?: string;
}

/**
 * As 3 teclas de preset do mixer simples (A) e da Mixagem, como grupo de rádio: tinta cheia na
 * ativa, marca e nome em até 2 linhas. Lugar sem preset fica tracejado, e a tecla de origem de
 * um Personalizado também.
 */
export function PresetKeys({
  keys,
  value,
  onChange,
  origin = null,
  pending = false,
  size = 'lg',
  extra,
  className,
}: PresetKeysProps) {
  const free = Math.max(SIMPLE_PRESET_SLOTS - keys.length, 0);
  const freeSlots = Array.from({ length: free }, (_, i) => (
    <span
      key={`free-${String(i)}`}
      className={styles.free}
      role={pending ? 'listitem' : undefined}
      data-fill={pending || undefined}
    >
      <span className={styles.srOnly}>{strings.mixer.simple.freeSlot}</span>
    </span>
  ));

  if (pending) {
    return (
      <ul
        aria-label={strings.mixer.presets}
        className={cx(styles.keys, styles[size], styles.pendingList, className)}
      >
        {keys.map((preset) => (
          <li key={preset.id} className={cx(styles.key, styles.pending)} data-fill>
            <PresetBars preset={preset} muted size={size === 'pc' ? 'sm' : undefined} />
            <span className={styles.name}>{preset.name}</span>
          </li>
        ))}
        {freeSlots}
      </ul>
    );
  }
  const radios = (
    <PresetRadios
      keys={keys}
      value={value}
      onChange={onChange}
      origin={origin}
      size={size}
      className={extra ? styles.contents : className}
    >
      {freeSlots}
    </PresetRadios>
  );
  if (!extra) return radios;
  return (
    <div className={cx(styles.keys, styles[size], className)}>
      {radios}
      {extra}
    </div>
  );
}

function PresetRadios({
  keys,
  value,
  onChange,
  origin,
  size,
  className,
  children,
}: Required<Pick<PresetKeysProps, 'keys' | 'value' | 'onChange' | 'size'>> & {
  origin: MixPreset | null;
  className?: string;
  children: ReactNode;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = keys.findIndex((p) => p.id === value?.id);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    // As setas do grupo não são o ±5 s do mixer.
    event.stopPropagation();
    const next = (index + delta + keys.length) % keys.length;
    const preset = keys[next];
    if (!preset) return;
    onChange(preset);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={strings.mixer.presets}
      className={cx(styles.keys, styles[size], className)}
    >
      {keys.map((preset, index) => {
        const checked = index === activeIndex;
        return (
          <button
            key={preset.id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            // Sem preset ativo nas teclas, a primeira recebe o Tab.
            tabIndex={checked || (activeIndex < 0 && index === 0) ? 0 : -1}
            className={cx(
              styles.key,
              checked && styles.active,
              value === null && preset.id === origin?.id && styles.origin,
            )}
            onClick={() => {
              onChange(preset);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
          >
            <PresetBars preset={preset} size={size === 'sm' || size === 'pc' ? 'sm' : 'md'} />
            <span className={styles.name}>{preset.name}</span>
          </button>
        );
      })}
      {children}
    </div>
  );
}
