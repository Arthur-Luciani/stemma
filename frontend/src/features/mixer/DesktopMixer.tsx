import { useEffect, useMemo, useRef, useState } from 'react';

import type { MixPreset } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { useUrlParam } from '../../app/useUrlParam';
import { STEMS, stemColorVar } from '../../audio/stems';
import { formatDuration, formatShortDate } from '../../lib/format';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { Icon } from '../../ui/Icon';
import { LedWave } from '../../ui/LedWave';
import { LED_PAD } from '../../ui/waveGrid';
import { SessionCover } from '../session/SessionCover';
import { AllPresetsPopover } from './AllPresetsPopover';
import styles from './DesktopMixer.module.css';
import { ExportPopover } from './ExportPanel';
import { Fader } from './Fader';
import { usePlayhead } from './hooks';
import { MetricsBadge } from './MetricsBadge';
import { formatPan } from './mixState';
import { MuteSoloButton } from './MuteSoloButton';
import { PanControl } from './PanControl';
import { PresetKeys } from './PresetKeys';
import { mixingPresets } from './presets';
import { PresetsPanel } from './PresetsPanel';
import { formatSectionRange, formatSectionTime } from './sections';
import { SectionsPanel } from './SectionsPanel';
import { useTimelineGesture } from './timeline';
import { TimeRuler } from './TimeRuler';
import { Transport } from './Transport';
import { useSectionEditor } from './useSectionEditor';
import {
  PANEL_PARAM,
  PRESETS_PANEL,
  stemLabel,
  type MixerViewProps,
  type SectionKeys,
} from './views';
import { stemPeaksMap, waveBrightness } from './waveBrightness';

/**
 * Mixer do PC (#116, painel "Mixer · PC"), numa tela só: cabeçalho com as 3 teclas do Na
 * Mixagem, "Todos · N" e Salvar preset; transporte com moldura (tempo em décimos, loop, LUFS,
 * Exportar); a régua com os trechos; as 4 faixas; a coluna Trechos (ou o painel Presets,
 * `?painel=presets`, ADR 0023) e o rodapé com os atalhos. O loop é o trecho ativo da coluna
 * (ADR 0022); arrastar nas faixas move só o cursor.
 */
export function DesktopMixer({
  session,
  engine,
  peaks,
  mixer,
  duration,
  exportOpen,
  onOpenExport,
  onCloseExport,
  onEdit,
  onSavePreset,
  onManagePresets,
  sectionKeysRef,
}: MixerViewProps & { sectionKeysRef: { current: SectionKeys | null } }) {
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  usePlayhead(engine, root, time, formatSectionTime);
  const goBack = useGoBack('/');

  const { state, presets, preset, dispatch } = mixer;
  const keys = mixingPresets(presets).pinned;
  // Tecla de origem do Personalizado: a do último preset aplicado (tracejada), como na Mixagem.
  const [origin, setOrigin] = useState<MixPreset | null>(preset);
  if (preset !== null && preset.id !== origin?.id) setOrigin(preset);
  const apply = (p: MixPreset) => {
    dispatch({ type: 'preset', preset: p });
  };

  const [panel] = useUrlParam(PANEL_PARAM);
  const editor = useSectionEditor(session.id, engine, duration);
  const { active } = editor;
  const timeline = useRef<HTMLDivElement>(null);
  const { handlers } = useTimelineGesture({
    duration,
    // O tempo vai da borda do primeiro LED à do último, como o cursor.
    inset: LED_PAD,
    onSeek: (seconds) => engine?.seek(seconds),
    // Enquanto arrasta, o playhead segue o mouse (CSS var na própria linha do tempo).
    onScrub: (seconds) => {
      const el = timeline.current;
      if (!el) return;
      if (seconds === null || !(duration > 0)) el.style.removeProperty('--progress');
      else el.style.setProperty('--progress', String(seconds / duration));
    },
  });

  const { mark, next, toggleLoop } = editor;
  useEffect(() => {
    sectionKeysRef.current = { mark, next, toggleLoop };
    return () => {
      sectionKeysRef.current = null;
    };
  }, [sectionKeysRef, mark, next, toggleLoop]);

  // Mesma referência entre renders: o canvas só refaz a forma quando os peaks chegam.
  const { vocals, drums, bass, other } = peaks;
  const waves = useMemo(
    () => stemPeaksMap({ vocals, drums, bass, other }),
    [vocals, drums, bass, other],
  );
  const brightness = waveBrightness(state.stems);
  const loop = active ? { a: active.start_s, b: active.end_s } : null;

  const custom = preset === null;
  const anySolo = STEMS.some((stem) => state.stems[stem].solo);

  return (
    <div ref={root} className={styles.mixer}>
      <header className={styles.header}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.mixer.back}
          className={styles.back}
          onClick={goBack}
        />
        <SessionCover session={session} size={72} doorTarget />
        <div className={styles.identity}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{session.title}</h1>
            <Button
              variant="ghost"
              size="sm"
              icon="edit"
              iconOnly
              label={strings.mixer.editIdentity}
              onClick={onEdit}
            />
          </div>
          <div className={styles.meta}>
            {session.artist} ·{' '}
            <span className={styles.mono}>
              {[
                session.code,
                formatDuration(session.duration_s),
                strings.mixer.createdOn(formatShortDate(session.created_at)),
              ].join(' · ')}
            </span>
          </div>
        </div>
        <div className={styles.presets}>
          {custom && (
            <span role="status" className={styles.customTag}>
              {strings.mixer.preset.custom}
            </span>
          )}
          <PresetKeys size="pc" keys={keys} value={preset} origin={origin} onChange={apply} />
          <AllPresetsPopover
            presets={presets}
            active={preset}
            onApply={apply}
            onManage={onManagePresets}
          />
          {/* Como no painel: salvar faz sentido com o mix Personalizado. */}
          <button type="button" className={styles.save} disabled={!custom} onClick={onSavePreset}>
            {strings.mixer.preset.save}
          </button>
        </div>
      </header>

      <Frame className={styles.transport}>
        <Transport engine={engine} variant="pc" />
        <div className={styles.time} aria-label={strings.mixer.time}>
          <span ref={time} className={styles.now}>
            {formatSectionTime(0)}
          </span>
          <span className={styles.total}> / {formatSectionTime(duration)}</span>
        </div>
        <span className={styles.spacer} />
        {active && (
          <span className={styles.loopChip}>
            <span className={styles.loopText}>
              {strings.sections.chip(active.name, formatSectionRange(active))}
            </span>
            <button
              type="button"
              className={styles.loopOff}
              aria-label={strings.sections.loopOff}
              title={strings.sections.loopOff}
              onClick={editor.deactivate}
            >
              <Icon name="close" size={20} />
            </button>
          </span>
        )}
        <MetricsBadge metrics={session.metrics} className={styles.metrics} />
        <ExportPopover
          session={session}
          mixer={mixer}
          open={exportOpen}
          onOpen={onOpenExport}
          onClose={onCloseExport}
        />
      </Frame>

      <div className={styles.body}>
        <div className={styles.lanesArea}>
          <TimeRuler
            duration={duration}
            sections={editor.sections ?? []}
            activeId={active?.id ?? null}
            className={styles.ruler}
          />
          <div className={styles.lanes}>
            {STEMS.map((stem) => {
              const control = state.stems[stem];
              const name = stemLabel(stem);
              // Mudo ou calado pelo solo de outro: hachura e nome apagado (forma, não só cor).
              const silent = control.mute || (anySolo && !control.solo);
              // Como na Mixagem: "calado" só pelo solo de outro (fader em 0 continua "0%").
              const value = control.mute
                ? strings.mixer.mixing.muted
                : silent
                  ? strings.mixer.mixing.silenced
                  : `${String(control.volume)}%`;
              return (
                <section
                  key={stem}
                  className={cx(styles.lane, silent && styles.silent)}
                  aria-label={name}
                  data-passage={`lane-${stem}`}
                >
                  <div className={styles.laneHeader}>
                    <div className={styles.laneTop}>
                      <span
                        className={styles.chip}
                        style={{ backgroundColor: stemColorVar(stem) }}
                      />
                      <h2 className={styles.stemName}>{name}</h2>
                      <MuteSoloButton
                        kind="mute"
                        size="pc"
                        stem={name}
                        active={control.mute}
                        onToggle={() => {
                          dispatch({ type: 'mute', stem });
                        }}
                      />
                      <MuteSoloButton
                        kind="solo"
                        size="pc"
                        stem={name}
                        active={control.solo}
                        onToggle={() => {
                          dispatch({ type: 'solo', stem });
                        }}
                      />
                    </div>
                    <div className={styles.controlRow}>
                      <span className={styles.controlLabel}>{strings.mixer.vol}</span>
                      <Fader
                        value={control.volume}
                        label={strings.mixer.volume(name)}
                        color={stemColorVar(stem)}
                        onChange={(v) => {
                          dispatch({ type: 'volume', stem, value: v });
                        }}
                      />
                      <span className={styles.value}>{value}</span>
                    </div>
                    <div className={styles.controlRow}>
                      <span className={styles.controlLabel}>{strings.mixer.panShort}</span>
                      <PanControl
                        value={control.pan}
                        label={strings.mixer.pan(name)}
                        onChange={(v) => {
                          dispatch({ type: 'pan', stem, value: v });
                        }}
                      />
                      <span className={styles.value}>{formatPan(control.pan)}</span>
                    </div>
                  </div>
                  {/* A onda em LED do stem: M, S e volume mudam o brilho; o loop clareia o fundo. */}
                  <LedWave
                    mode="lane"
                    stem={stem}
                    className={styles.wave}
                    peaks={waves}
                    brightness={brightness}
                    loop={loop}
                    duration={duration}
                  />
                </section>
              );
            })}
            {/* O cursor atravessa as faixas; clicar ou arrastar move o cursor. */}
            <div ref={timeline} className={styles.timeline} {...handlers}>
              <div className={styles.playhead} />
            </div>
          </div>
          <footer className={styles.hints}>
            {strings.mixer.shortcuts.map(([k, action]) => (
              <span key={k}>
                <kbd className={styles.kbd}>{k}</kbd> {action}
              </span>
            ))}
          </footer>
        </div>
        {panel === PRESETS_PANEL ? (
          <PresetsPanel
            stems={state.stems}
            dispatch={dispatch}
            hold={mixer.hold}
            className={styles.sections}
          />
        ) : (
          <SectionsPanel editor={editor} className={styles.sections} />
        )}
      </div>
    </div>
  );
}
