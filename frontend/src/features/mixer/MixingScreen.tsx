import { useRef, useState } from 'react';

import type { MixPreset } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { usePlayhead } from './hooks';
import { MixLanes } from './MixLane';
import styles from './MixingScreen.module.css';
import { PresetBars } from './PresetBars';
import { PresetKeys } from './PresetKeys';
import { mixingPresets, simplePresets } from './presets';
import { usePresetsNav } from './presetsNav';
import { SeekBar } from './SeekBar';
import { Transport } from './Transport';
import { formatShortClock, type MixerViewProps } from './views';

/** `?todos=1`: a gaveta com todos os presets. */
export const ALL_PRESETS_PARAM = 'todos';

/**
 * Mixagem (`?view=mixagem`), no celular em pé: tela cheia sem rolagem. Os 3 presets do mixer
 * A + "Todos · N" (gaveta com Na Mixagem, Outros e Gerenciar), as 4 faixas (cor, nome, valor,
 * M · S · pan numa linha e o fader inteiro embaixo) e o transporte compacto no rodapé.
 * Mexer em qualquer coisa dá "Personalizado" e libera o Salvar preset.
 */
export function MixingScreen({
  engine,
  mixer,
  duration,
  onSavePreset,
  onBack,
}: Pick<MixerViewProps, 'engine' | 'mixer' | 'duration' | 'onSavePreset'> & {
  onBack: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, formatShortClock, scrubbing);
  const { state, presets, preset, dispatch } = mixer;
  const { keys, aside } = simplePresets(presets, preset);
  const [allParam, openAll, closeAll] = useUrlParam(ALL_PRESETS_PARAM);
  const custom = preset === null;
  const nav = usePresetsNav();

  // O preset de onde veio o Personalizado (só nesta tela): a tecla dele fica tracejada.
  const [origin, setOrigin] = useState<MixPreset | null>(preset);
  if (preset !== null && preset.id !== origin?.id) setOrigin(preset);

  const apply = (p: MixPreset) => {
    dispatch({ type: 'preset', preset: p });
  };

  return (
    <div ref={root} className={styles.screen}>
      <header className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.mixer.mixing.back}
          onClick={onBack}
        />
        <h1 className={styles.title}>{strings.mixer.mixing.title}</h1>
        <button
          type="button"
          className={cx(styles.save, custom && styles.saveReady)}
          disabled={!custom}
          onClick={onSavePreset}
        >
          {strings.mixer.mixing.save}
        </button>
      </header>

      <div className={styles.body}>
        <div className={styles.presetsHead}>
          <div className={styles.labelRow}>
            <h2 className={styles.label}>{strings.mixer.presets}</h2>
            {aside && (
              <span className={styles.tag} role="status">
                {aside.kind === 'custom'
                  ? strings.mixer.preset.custom
                  : strings.mixer.mixing.activeHidden(aside.name)}
              </span>
            )}
          </div>
          <button
            type="button"
            className={styles.link}
            aria-haspopup="dialog"
            onClick={() => {
              openAll('1');
            }}
          >
            {strings.mixer.mixing.all(presets.length)}
          </button>
        </div>
        <PresetKeys size="md" keys={keys} value={preset} origin={origin} onChange={apply} />

        <div className={styles.spacer} />

        <MixLanes stems={state.stems} dispatch={dispatch} />
      </div>

      <footer className={styles.bottom}>
        <SeekBar
          duration={duration}
          onSeek={(seconds) => engine?.seek(seconds)}
          onScrub={(seconds) => {
            scrubbing.current = seconds !== null;
            const shown = seconds ?? engine?.getPosition() ?? 0;
            if (time.current) time.current.textContent = formatShortClock(shown);
          }}
        />
        <div className={styles.bottomRow}>
          <span className={styles.clock} aria-label={strings.mixer.time}>
            <span ref={time}>{formatShortClock(0)}</span>{' '}
            <span className={styles.total}>/ {formatShortClock(duration)}</span>
          </span>
          <Transport engine={engine} variant="compact" />
        </div>
      </footer>

      <AllPresetsSheet
        open={allParam !== null}
        presets={presets}
        active={preset}
        onClose={closeAll}
        onApply={(p) => {
          apply(p);
          closeAll();
        }}
        onManage={() => {
          // O gerenciador entra no lugar da gaveta: o back volta direto para a Mixagem.
          nav.open(undefined, ALL_PRESETS_PARAM);
        }}
      />
    </div>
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
function AllPresetsSheet({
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
