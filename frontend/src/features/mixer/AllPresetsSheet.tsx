import type { MixPreset } from '../../api/types';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { cx } from '../../ui/cx';
import { ALL_PRESETS_PARAM, useAllPresets } from './allPresets';
import styles from './AllPresetsSheet.module.css';
import { PresetBars } from './PresetBars';
import { mixingPresets } from './presets';
import { usePresetsNav } from './presetsNav';

/** "Todos · N" como tecla tracejada, no 4º lugar das teclas deitadas (#84). */
export function AllPresetsKey({ count, onOpen }: { count: number; onOpen: () => void }) {
  return (
    <button type="button" className={styles.key} aria-haspopup="dialog" onClick={onOpen}>
      {strings.mixer.mixing.all(count)}
    </button>
  );
}

interface AllPresetsProps {
  presets: readonly MixPreset[];
  active: MixPreset | null;
  onApply: (preset: MixPreset) => void;
}

/**
 * A gaveta "Todos os presets" ligada à URL: tocar aplica e fecha; Gerenciar abre o gerenciador
 * no lugar dela (o back volta direto para a tela de antes).
 */
export function AllPresets({ presets, active, onApply }: AllPresetsProps) {
  const all = useAllPresets();
  const nav = usePresetsNav();
  return (
    <AllPresetsSheet
      open={all.isOpen}
      presets={presets}
      active={active}
      onClose={all.close}
      onApply={(p) => {
        onApply(p);
        all.close();
      }}
      onManage={() => {
        nav.open(undefined, ALL_PRESETS_PARAM);
      }}
    />
  );
}

interface AllPresetsSheetProps {
  open: boolean;
  presets: readonly MixPreset[];
  active: MixPreset | null;
  onClose: () => void;
  onApply: (preset: MixPreset) => void;
  onManage: () => void;
}

/** "Todos os presets": Na Mixagem (Original + 2) e Outros; tocar aplica e fecha. */
export function AllPresetsSheet({
  open,
  presets,
  active,
  onClose,
  onApply,
  onManage,
}: AllPresetsSheetProps) {
  const { pinned, others } = mixingPresets(presets);
  const row = (p: MixPreset) => {
    const on = p.id === active?.id;
    return (
      <li key={p.id}>
        <button
          type="button"
          className={cx(styles.row, on && styles.rowActive)}
          aria-pressed={on}
          onClick={() => {
            onApply(p);
          }}
        >
          <PresetBars preset={p} />
          <span className={styles.rowName}>{p.name}</span>
          {on && <span className={styles.activeTag}>{strings.mixer.mixing.active}</span>}
        </button>
      </li>
    );
  };
  return (
    <BottomSheet open={open} onClose={onClose} label={strings.mixer.mixing.allTitle}>
      <div className={styles.all}>
        <div className={styles.allHead}>
          <h2 className={styles.sheetTitle}>{strings.mixer.mixing.allTitle}</h2>
          <button type="button" className={styles.link} onClick={onManage}>
            {strings.mixer.preset.manageShort}
          </button>
        </div>
        {presets.length === 0 ? (
          <p className={styles.allHint}>{strings.mixer.preset.empty}</p>
        ) : (
          <>
            <h3 className={styles.label}>{strings.mixer.mixing.pinned}</h3>
            <ul className={styles.rows} aria-label={strings.mixer.mixing.pinned}>
              {pinned.map(row)}
            </ul>
          </>
        )}
        {others.length > 0 && (
          <>
            <h3 className={cx(styles.label, styles.othersLabel)}>{strings.mixer.mixing.others}</h3>
            <ul className={styles.rows} aria-label={strings.mixer.mixing.others}>
              {others.map(row)}
            </ul>
          </>
        )}
        <p className={styles.allHint}>{strings.mixer.mixing.allHint}</p>
      </div>
    </BottomSheet>
  );
}
