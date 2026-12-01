import { useRef, useState } from 'react';

import type { MixPreset, Stem } from '../../api/types';
import { useSwapUrlParam, useUrlParam } from '../../app/useUrlParam';
import { STEMS, stemColorVar } from '../../audio/stems';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Fader } from './Fader';
import { usePlayhead } from './hooks';
import { formatPan, type StemsMix } from './mixState';
import styles from './MixingScreen.module.css';
import { MuteSoloButton } from './MuteSoloButton';
import { PanControl } from './PanControl';
import { PresetKeys } from './PresetKeys';
import { PresetMark } from './PresetMark';
import { mixingSections, simplePresets } from './presets';
import { SeekBar } from './SeekBar';
import { Transport } from './Transport';
import {
  formatShortClock,
  PANEL_PARAM,
  PRESETS_PANEL,
  stemLabel,
  type MixerViewProps,
} from './views';

/** `?todos=1`: a gaveta com todos os presets. `?pan=<stem>`: o ajuste do pan. */
export const ALL_PRESETS_PARAM = 'todos';
export const PAN_PARAM = 'pan';

const isStem = (value: string | null): value is Stem =>
  value !== null && (STEMS as readonly string[]).includes(value);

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
  const [panParam, openPan, closePan] = useUrlParam(PAN_PARAM);
  const panStem = isStem(panParam) ? panParam : null;
  const custom = preset === null;
  const anySolo = STEMS.some((stem) => state.stems[stem].solo);
  const swap = useSwapUrlParam();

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

        <div className={styles.lanes}>
          {STEMS.map((stem) => (
            <Lane
              key={stem}
              stem={stem}
              control={state.stems[stem]}
              silent={anySolo && !state.stems[stem].solo}
              onVolume={(value) => {
                dispatch({ type: 'volume', stem, value });
              }}
              onMute={() => {
                dispatch({ type: 'mute', stem });
              }}
              onSolo={() => {
                dispatch({ type: 'solo', stem });
              }}
              onOpenPan={() => {
                openPan(stem);
              }}
            />
          ))}
        </div>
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
          swap(ALL_PRESETS_PARAM, PANEL_PARAM, PRESETS_PANEL);
        }}
      />

      <BottomSheet
        open={panStem !== null}
        onClose={closePan}
        label={panStem ? strings.mixer.panFine(stemLabel(panStem)) : ''}
      >
        {panStem && (
          <div className={styles.panSheet}>
            <div className={styles.panHead}>
              <h2 className={styles.sheetTitle}>{strings.mixer.panFine(stemLabel(panStem))}</h2>
              <span className={styles.panValue}>{formatPan(state.stems[panStem].pan)}</span>
            </div>
            <PanControl
              variant="wide"
              className={styles.panSlider}
              value={state.stems[panStem].pan}
              label={strings.mixer.pan(stemLabel(panStem))}
              onChange={(value) => {
                dispatch({ type: 'pan', stem: panStem, value });
              }}
            />
            <div className={styles.panScale} aria-hidden="true">
              <span>{strings.mixer.mixing.panLeft}</span>
              <span>{strings.mixer.mixing.panMid}</span>
              <span>{strings.mixer.mixing.panRight}</span>
            </div>
            <div className={styles.panActions}>
              <Button
                variant="secondary"
                block
                onClick={() => {
                  dispatch({ type: 'pan', stem: panStem, value: 0 });
                }}
              >
                {strings.mixer.mixing.panCenter}
              </Button>
              <Button variant="primary" block onClick={closePan}>
                {strings.mixer.mixing.panDone}
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

interface LaneProps {
  stem: Stem;
  control: StemsMix[Stem];
  /** Fora de um solo de outro stem ("calado"). */
  silent: boolean;
  onVolume: (value: number) => void;
  onMute: () => void;
  onSolo: () => void;
  onOpenPan: () => void;
}

/** Uma faixa: cor, nome, valor, M · S · pan numa linha e o fader inteiro embaixo. */
function Lane({ stem, control, silent, onVolume, onMute, onSolo, onOpenPan }: LaneProps) {
  const name = stemLabel(stem);
  const quiet = control.mute || silent;
  const pan = formatPan(control.pan);
  return (
    <section className={cx(styles.lane, quiet && styles.quiet)} aria-label={name}>
      <div className={styles.laneTop}>
        <span className={styles.chip} style={{ '--stem': stemColorVar(stem) } as never} />
        <h3 className={styles.stemName}>{name}</h3>
        <span className={styles.value}>
          {control.mute
            ? strings.mixer.mixing.muted
            : silent
              ? strings.mixer.mixing.silenced
              : `${String(control.volume)}%`}
        </span>
        <MuteSoloButton
          kind="mute"
          size="lane"
          stem={name}
          active={control.mute}
          onToggle={onMute}
        />
        <MuteSoloButton
          kind="solo"
          size="lane"
          stem={name}
          active={control.solo}
          onToggle={onSolo}
        />
        <button
          type="button"
          className={styles.pan}
          aria-label={strings.mixer.mixing.panOpen(name, pan)}
          aria-haspopup="dialog"
          onClick={onOpenPan}
        >
          <span className={styles.panLabel} aria-hidden="true">
            {strings.mixer.mixing.panShort}
          </span>
          <span aria-hidden="true">{pan}</span>
        </button>
      </div>
      <Fader
        size="lane"
        value={control.volume}
        label={strings.mixer.volume(name)}
        color={stemColorVar(stem)}
        silent={quiet}
        onChange={(value) => {
          onVolume(Math.round(value));
        }}
      />
    </section>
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

/** "Todos os presets": Na Mixagem (as teclas) e Outros; tocar aplica e fecha. */
function AllPresetsSheet({
  open,
  presets,
  active,
  onClose,
  onApply,
  onManage,
}: AllPresetsSheetProps) {
  const { pinned, others } = mixingSections(presets);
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
          <PresetMark preset={p} />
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
