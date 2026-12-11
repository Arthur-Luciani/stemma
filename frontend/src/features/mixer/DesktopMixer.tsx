import { useCallback, useMemo, useRef, useState, type CSSProperties } from 'react';

import type { MixPreset } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { useUrlParam } from '../../app/useUrlParam';
import { lockToLoop } from '../../audio/mixLogic';
import { STEMS, stemColorVar } from '../../audio/stems';
import { formatDuration, formatShortDate } from '../../lib/format';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { LedWave } from '../../ui/LedWave';
import { LED_PAD } from '../../ui/waveGrid';
import { SessionCover } from '../session/SessionCover';
import { useShowStorage } from '../cloud/storage';
import { StorageLink } from '../cloud/StorageMark';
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
import { formatSectionTime } from './sections';
import { SectionsPanel } from './SectionsPanel';
import { useTimelineGesture } from './timeline';
import { TimeRuler } from './TimeRuler';
import { TrainingPopover } from '../training/TrainingDialogs';
import { TRAINING_PARAM } from '../training/training';
import { useClickSettings } from '../training/useClick';
import { Transport } from './Transport';
import { PANEL_PARAM, PRESETS_PANEL, stemLabel, type MixerViewProps } from './views';
import { stemPeaksMap, waveBrightness } from './waveBrightness';

/** O compasso (4 batidas) em % da música, o espaço entre os traços da faixa Clique. */
function barPercent(bpm: number | null, duration: number): number {
  const bar = (4 * 60) / (bpm !== null && bpm > 0 ? bpm : 120);
  return duration > 0 ? Math.min(100, (bar / duration) * 100) : 100;
}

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
  sections: editor,
}: MixerViewProps) {
  const root = useRef<HTMLDivElement>(null);
  const hints = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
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
  const [training, openTraining, closeTraining] = useUrlParam(TRAINING_PARAM);
  const { active, draft } = editor;
  const loop = active ? { a: active.start_s, b: active.end_s } : null;
  // O que acende nas faixas: o loop, ou o rascunho do começo até o cursor (ADR 0027).
  const lit = loop ?? (draft ? { a: draft.start, b: draft.end ?? draft.start } : null);
  const position = useCallback(() => engine?.getPosition() ?? 0, [engine]);
  const following = draft !== null && draft.end === null;
  const timeline = useRef<HTMLDivElement>(null);
  const { handlers } = useTimelineGesture({
    duration,
    // O tempo vai da borda do primeiro LED à do último, como o cursor.
    inset: LED_PAD,
    // Com loop, o cursor fica preso nele: clicar fora vai à ponta mais perto (ADR 0027).
    onSeek: (seconds) => engine?.seek(lockToLoop(seconds, loop).position),
    // Enquanto arrasta, o playhead segue o mouse (CSS var na própria linha do tempo).
    onScrub: (raw) => {
      const el = timeline.current;
      if (!el) return;
      if (raw === null || !(duration > 0)) el.style.removeProperty('--progress');
      else el.style.setProperty('--progress', String(lockToLoop(raw, loop).position / duration));
    },
  });

  // Mesma referência entre renders: o canvas só refaz a forma quando os peaks chegam.
  const { vocals, drums, bass, other } = peaks;
  const waves = useMemo(
    () => stemPeaksMap({ vocals, drums, bass, other }),
    [vocals, drums, bass, other],
  );
  const brightness = waveBrightness(state.stems);

  const showStorage = useShowStorage();
  const custom = preset === null;
  // A faixa Clique (#215) só existe com o clique ligado (e com batidas para seguir).
  const clickOn = useClickSettings(engine).enabled && session.has_beats === true;
  // O que a janelinha do Treino não pode tocar: o rodapé de atalhos (ou, sem ele, o fim da área).
  const trainingLimit = useCallback((): number | null => {
    const footer = hints.current;
    if (footer && footer.offsetHeight > 0) return footer.getBoundingClientRect().top;
    return area.current?.getBoundingClientRect().bottom ?? null;
  }, []);
  const anySolo = STEMS.some((stem) => state.stems[stem].solo);

  return (
    <div ref={root} className={styles.mixer} data-click={clickOn || undefined}>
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
            {showStorage && <StorageLink storage={session.storage} />}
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
        <TrainingPopover
          session={session}
          engine={engine}
          open={training !== null}
          onOpen={() => {
            openTraining('1');
          }}
          onClose={closeTraining}
          limit={trainingLimit}
        />
        <span className={styles.spacer} />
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
        <div ref={area} className={styles.lanesArea}>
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
                  {/* A onda em LED do stem: M, S e volume mudam o brilho; fora do loop, apaga. */}
                  <LedWave
                    mode="lane"
                    stem={stem}
                    className={styles.wave}
                    peaks={waves}
                    brightness={brightness}
                    loop={lit}
                    litTo={following ? position : null}
                    duration={duration}
                  />
                </section>
              );
            })}
            {clickOn && (
              <section
                className={cx(styles.lane, styles.clickLane, state.click.mute && styles.silent)}
                aria-label={strings.training.click.lane}
                data-passage="lane-click"
              >
                <div className={cx(styles.laneHeader, styles.clickHeader)}>
                  <span className={cx(styles.chip, styles.clickChip)} aria-hidden="true" />
                  <h2 className={styles.stemName}>{strings.training.click.lane}</h2>
                  <Fader
                    value={state.click.volume}
                    label={strings.training.click.laneVolume}
                    color="var(--ink)"
                    silent={state.click.mute}
                    defaultValue={70}
                    className={styles.clickFader}
                    onChange={(v) => {
                      dispatch({ type: 'click', patch: { volume: Math.round(v) } });
                    }}
                  />
                  <MuteSoloButton
                    kind="mute"
                    size="pc"
                    stem={strings.training.click.lane}
                    active={state.click.mute}
                    onToggle={() => {
                      dispatch({ type: 'click', patch: { mute: !state.click.mute } });
                    }}
                  />
                </div>
                {/* Um traço por compasso (4 batidas), mais fraco com o volume baixo ou mudo. */}
                <div
                  role="img"
                  aria-label={strings.training.click.laneTicks}
                  className={styles.clickPanel}
                >
                  <span
                    className={styles.clickTicks}
                    style={
                      {
                        '--bar': `${String(barPercent(session.bpm, duration))}%`,
                        opacity: state.click.mute ? 0.14 : 0.35 + 0.65 * (state.click.volume / 100),
                      } as CSSProperties
                    }
                  />
                </div>
              </section>
            )}
            {/* O cursor atravessa as faixas; clicar ou arrastar move o cursor. */}
            <div ref={timeline} className={styles.timeline} {...handlers}>
              <div className={styles.playhead} />
            </div>
          </div>
          <footer ref={hints} className={styles.hints}>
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
            click={state.click}
            dispatch={dispatch}
            hold={mixer.hold}
            className={styles.sections}
          />
        ) : (
          <SectionsPanel editor={editor} engine={engine} className={styles.sections} />
        )}
      </div>
    </div>
  );
}
