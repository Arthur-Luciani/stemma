import { useRef, type KeyboardEvent } from 'react';

import type { MixPreset } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { Button } from '../../ui/Button';
import { PresetBars } from './PresetBars';
import { PresetMore } from './PresetMore';
import { mixingPresets } from './presets';
import styles from './PresetSelector.module.css';

interface PresetSelectorProps {
  presets: readonly MixPreset[];
  /** Preset derivado do mix; `null` = nenhum da lista ("Personalizado"). */
  value: MixPreset | null;
  onChange: (preset: MixPreset) => void;
  /** Abrem "Salvar como preset" e o gerenciador. Sem eles, os botões somem. */
  onSave?: () => void;
  onManage?: () => void;
  className?: string;
}

/**
 * Presets como grupo de rádio (setas do teclado): o "Na Mixagem" (Original + 2 escolhidos); os
 * Outros ficam no "Mais · N". Um preset ativo fora das pílulas aparece em texto ("Ativo: …"), e
 * "Personalizado" quando o mix não bate com nenhum preset. Cada preset aparece com as
 * mini-barras e o nome, cortado se faltar espaço (ADR 0023). Até a #84 (1g) e a #85 (PC).
 */
export function PresetSelector({
  presets,
  value,
  onChange,
  onSave,
  onManage,
  className,
}: PresetSelectorProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const custom = value === null;
  const { pinned: shown, others: hidden } = mixingPresets(presets);
  const activeHidden = value && !shown.some((p) => p.id === value.id) ? value : null;

  const activeIndex = shown.findIndex((p) => p.id === value?.id);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    // As setas do grupo não são o ±5 s do mixer.
    event.stopPropagation();
    const next = (index + delta + shown.length) % shown.length;
    const preset = shown[next];
    if (!preset) return;
    onChange(preset);
    refs.current[next]?.focus();
  };

  return (
    <div className={cx(styles.wrap, className)}>
      <div
        role="radiogroup"
        aria-label={strings.mixer.presets}
        className={cx(styles.group, styles.segmented)}
      >
        {shown.map((preset, index) => {
          const checked = preset.id === value?.id;
          return (
            <button
              key={preset.id}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              // Sem preset ativo no grupo, o primeiro recebe o Tab.
              tabIndex={checked || (activeIndex < 0 && index === 0) ? 0 : -1}
              className={cx(styles.item, checked && styles.active)}
              onClick={() => {
                onChange(preset);
              }}
              onKeyDown={(event) => {
                onKeyDown(event, index);
              }}
            >
              <PresetBars preset={preset} size="sm" />
              <span className={styles.label}>{preset.name}</span>
            </button>
          );
        })}
        {activeHidden && (
          <span role="status" className={cx(styles.custom, styles.customActive)}>
            <span className={styles.dot} aria-hidden="true" />
            {strings.mixer.mixing.activeHidden(activeHidden.name)}
          </span>
        )}
        {custom && (
          <span role="status" className={cx(styles.custom, styles.customActive)}>
            <span className={styles.dot} aria-hidden="true" />
            {strings.mixer.preset.custom}
          </span>
        )}
      </div>
      {presets.length === 0 && onSave && (
        <button type="button" className={styles.saveText} onClick={onSave}>
          <Icon name="bookmark_add" size={18} />
          {strings.mixer.preset.saveAs}
        </button>
      )}
      {presets.length > 0 && (
        <PresetMore
          hidden={hidden}
          active={value}
          onChange={onChange}
          onSave={onSave}
          onManage={onManage}
        />
      )}
      {presets.length > 0 && onSave && (
        <Button
          variant="ghost"
          icon="bookmark_add"
          iconOnly
          label={strings.mixer.preset.save}
          onClick={onSave}
        />
      )}
    </div>
  );
}
