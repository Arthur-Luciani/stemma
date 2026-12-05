import { useRef } from 'react';

import type { MixPreset } from '../../api/types';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { useAllPresets } from './allPresets';
import { AllPresets, AllPresetsKey } from './AllPresetsSheet';
import { usePlayhead } from './hooks';
import l from './Landscape.module.css';
import { MixStrips } from './MixLane';
import styles from './MixingScreen.module.css';
import { PresetKeys } from './PresetKeys';
import { simplePresets } from './presets';
import { formatSectionRange } from './sections';
import { Transport } from './Transport';
import { formatShortClock, type MixerViewProps } from './views';

/**
 * Mixagem (`?view=mixagem`) com o celular deitado (#84): 4 faders verticais lado a lado e, à
 * direita, os presets 2×2 + "Todos · N", Salvar como preset, o tempo e o transporte. Mexer em
 * qualquer coisa dá "Personalizado" e libera o Salvar. Em pé, a Mixagem é o `SimpleMixer` com os
 * stems no lugar do "Ir para" (R19, ADR 0026); a tecla de origem vem do `MixerScreen`, então
 * girar não a perde (nem a gaveta aberta, que está na URL).
 */
export function MixingScreen({
  engine,
  mixer,
  sections: editor,
  onSavePreset,
  onBack,
  origin,
}: Pick<MixerViewProps, 'engine' | 'mixer' | 'sections' | 'onSavePreset'> & {
  onBack: () => void;
  /** Preset de onde veio o Personalizado (a tecla tracejada), lembrado no `MixerScreen`. */
  origin: MixPreset | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, formatShortClock, scrubbing);
  const { state, presets, preset, dispatch } = mixer;
  const { keys, aside } = simplePresets(presets, preset);
  const all = useAllPresets();
  const custom = preset === null;

  const apply = (p: MixPreset) => {
    dispatch({ type: 'preset', preset: p });
  };
  const back = (
    <Button
      variant="ghost"
      icon="chevron_left"
      iconOnly
      label={strings.mixer.mixing.back}
      className={l.back}
      onClick={onBack}
    />
  );
  const tagText = aside
    ? aside.kind === 'custom'
      ? strings.mixer.preset.custom
      : strings.mixer.mixing.activeHidden(aside.name)
    : null;
  const tag = tagText && (
    <span className={l.tag} role="status">
      {tagText}
    </span>
  );
  const clock = <span ref={time}>{formatShortClock(0)}</span>;
  const allSheet = <AllPresets presets={presets} active={preset} onApply={apply} />;

  return (
    <div ref={root} className={cx(l.screen, l.row)} data-layout="wide">
      <div className={styles.stripsColumn}>
        <div className={l.top}>
          {back}
          <h1 className={l.heading}>{strings.mixer.mixing.title}</h1>
          {tag}
        </div>
        <MixStrips className={styles.strips} stems={state.stems} dispatch={dispatch} />
      </div>

      <div className={styles.sideColumn}>
        <PresetKeys
          size="sm"
          keys={keys}
          value={preset}
          origin={origin}
          onChange={apply}
          extra={<AllPresetsKey count={presets.length} onOpen={all.open} />}
        />
        <button
          type="button"
          className={cx(styles.save, styles.saveWide, custom && styles.saveReady)}
          disabled={!custom}
          onClick={onSavePreset}
        >
          {strings.mixer.preset.saveAs}
        </button>
        <div className={l.spacer} />
        {/* Sem lista de trechos aqui: o loop e o Desligar, acima do tempo (ADR 0027). */}
        {editor.active && (
          <div className={styles.loopLine}>
            <span className={styles.loopText}>
              <span className={styles.loopLabel}>{strings.sections.inLoop}</span>
              <span className={styles.loopName}>
                {strings.sections.loopLine(editor.active.name, formatSectionRange(editor.active))}
              </span>
            </span>
            <button
              type="button"
              className={styles.loopOff}
              aria-label={strings.sections.loopOffLabel(editor.active.name)}
              onClick={editor.deactivate}
            >
              {strings.sections.loopOff}
            </button>
          </div>
        )}
        <div className={styles.sideBottom}>
          <span className={cx(l.clock, styles.sideClock)} aria-label={strings.mixer.time}>
            {clock}
          </span>
          <Transport engine={engine} variant="compact" />
        </div>
      </div>
      {allSheet}
    </div>
  );
}
