import { useEffect, useId, useRef, useState } from 'react';

import type { MixPreset } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './AllPresetsPopover.module.css';
import { PresetBars } from './PresetBars';
import { mixingPresets } from './presets';

interface AllPresetsPopoverProps {
  presets: readonly MixPreset[];
  /** Preset derivado do mix (`null` = Personalizado). */
  active: MixPreset | null;
  onApply: (preset: MixPreset) => void;
  /** Gerenciar: o painel Presets no lugar da coluna Trechos. */
  onManage: () => void;
}

/**
 * "Todos · N" do cabeçalho do mixer do PC (#116, painel): um popover ancorado com todos os
 * presets (os da Mixagem primeiro) e Gerenciar. Clicar aplica e fecha; Esc e clique fora fecham.
 */
export function AllPresetsPopover({ presets, active, onApply, onManage }: AllPresetsPopoverProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { pinned, others } = mixingPresets(presets);
  const pinnedIds = new Set(pinned.map((p) => p.id));

  useEffect(() => {
    if (!open) return;
    // O foco entra no popover: as teclas do mixer (1–4, P…) não mexem no mix atrás dele.
    root.current?.querySelector<HTMLElement>('[role="dialog"] button')?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
  };

  return (
    <div ref={root} className={styles.wrap}>
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setOpen((v) => !v);
        }}
      >
        {strings.mixer.mixing.all(presets.length)} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div
          id={id}
          role="dialog"
          aria-label={strings.mixer.mixing.allTitle}
          className={styles.popover}
        >
          <div className={styles.head}>
            <h2 className={styles.title}>{strings.mixer.mixing.allTitle}</h2>
            <button
              type="button"
              className={styles.manage}
              onClick={() => {
                close();
                onManage();
              }}
            >
              {strings.mixer.preset.manageShort}
            </button>
          </div>
          {presets.length === 0 ? (
            <p className={styles.empty}>{strings.mixer.preset.empty}</p>
          ) : (
            <ul className={styles.list}>
              {[...pinned, ...others].map((preset) => {
                const on = preset.id === active?.id;
                const where = pinnedIds.has(preset.id)
                  ? strings.mixer.mixing.inMixing
                  : on
                    ? strings.mixer.mixing.activeLower
                    : '';
                return (
                  <li key={preset.id}>
                    <button
                      type="button"
                      className={cx(styles.row, on && styles.on)}
                      aria-pressed={on}
                      onClick={() => {
                        close();
                        onApply(preset);
                      }}
                    >
                      <PresetBars preset={preset} size="sm" />
                      <span className={styles.name}>{preset.name}</span>
                      {where && <span className={styles.where}>{where}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
