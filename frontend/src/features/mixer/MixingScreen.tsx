import { useRef, useState } from 'react';

import type { MixPreset } from '../../api/types';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { useIsLandscape } from '../../ui/useMediaQuery';
import { useAllPresets } from './allPresets';
import { AllPresets, AllPresetsKey } from './AllPresetsSheet';
import { usePlayhead } from './hooks';
import l from './Landscape.module.css';
import { MixLanes, MixStrips } from './MixLane';
import styles from './MixingScreen.module.css';
import { PresetKeys } from './PresetKeys';
import { simplePresets } from './presets';
import { SeekBar } from './SeekBar';
import { Transport } from './Transport';
import { formatShortClock, type MixerViewProps } from './views';

/**
 * Mixagem (`?view=mixagem`), no celular: tela cheia sem rolagem. Os 3 presets do mixer A +
 * "Todos · N" (gaveta com Na Mixagem, Outros e Gerenciar), as 4 faixas e o transporte compacto.
 * Mexer em qualquer coisa dá "Personalizado" e libera o Salvar preset.
 *
 * Em pé: faixas horizontais (M · S · pan numa linha e o fader inteiro embaixo). Deitado (#84):
 * 4 faders verticais lado a lado e, à direita, os presets 2×2, Salvar como preset, o tempo e o
 * transporte. É o mesmo componente: girar não perde a tecla de origem nem a gaveta aberta.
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
  const landscape = useIsLandscape();
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, formatShortClock, scrubbing);
  const { state, presets, preset, dispatch } = mixer;
  const { keys, aside } = simplePresets(presets, preset);
  const all = useAllPresets();
  const custom = preset === null;

  // O preset de onde veio o Personalizado (só nesta tela): a tecla dele fica tracejada.
  const [origin, setOrigin] = useState<MixPreset | null>(preset);
  if (preset !== null && preset.id !== origin?.id) setOrigin(preset);

  const apply = (p: MixPreset) => {
    dispatch({ type: 'preset', preset: p });
  };
  const back = (
    <Button
      variant="ghost"
      icon="chevron_left"
      iconOnly
      label={strings.mixer.mixing.back}
      className={landscape ? l.back : undefined}
      onClick={onBack}
    />
  );
  const tagText = aside
    ? aside.kind === 'custom'
      ? strings.mixer.preset.custom
      : strings.mixer.mixing.activeHidden(aside.name)
    : null;
  const tagClass = landscape ? l.tag : styles.tag;
  const tag = tagText && (
    <span className={tagClass} role="status">
      {tagText}
    </span>
  );
  const clock = <span ref={time}>{formatShortClock(0)}</span>;
  const allSheet = <AllPresets presets={presets} active={preset} onApply={apply} />;

  if (landscape) {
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

  return (
    <div ref={root} className={styles.screen} data-layout="wide">
      <header className={styles.top}>
        {back}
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
            {tag}
          </div>
          <button type="button" className={styles.link} aria-haspopup="dialog" onClick={all.open}>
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
            {clock} <span className={styles.total}>/ {formatShortClock(duration)}</span>
          </span>
          <Transport engine={engine} variant="compact" />
        </div>
      </footer>
      {allSheet}
    </div>
  );
}
