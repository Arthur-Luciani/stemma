import { useEffect, useRef } from 'react';

import { useUrlParam } from '../../app/useUrlParam';
import { STEMS, stemColorVar } from '../../audio/stems';
import { formatClock, formatDuration, formatShortDate } from '../../lib/format';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { SessionCover } from '../session/SessionCover';
import styles from './DesktopMixer.module.css';
import { ExportPopover } from './ExportPanel';
import { Fader } from './Fader';
import { usePlayhead } from './hooks';
import { MetricsBadge } from './MetricsBadge';
import { MuteSoloButton } from './MuteSoloButton';
import { formatPan } from './mixState';
import { PanControl } from './PanControl';
import { PresetSelector } from './PresetSelector';
import { PresetsPanel } from './PresetsPanel';
import { formatSectionRange } from './sections';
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
import { Waveform } from './Waveform';

/**
 * Mixer do desktop (1440×900): cabeçalho, transport, régua, 4 lanes, a coluna Trechos (ou o
 * painel Presets, `?painel=presets`, ADR 0023) e dicas de atalho. O loop é o trecho ativo na coluna (ADR 0022); arrastar nas lanes move só o cursor.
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
  usePlayhead(engine, root, time);

  const { state, presets, preset, dispatch } = mixer;
  const [panel] = useUrlParam(PANEL_PARAM);
  const editor = useSectionEditor(session.id, engine, duration);
  const { active } = editor;
  const timeline = useRef<HTMLDivElement>(null);
  const { handlers } = useTimelineGesture({
    duration,
    onSeek: (seconds) => engine?.seek(seconds),
    // Enquanto arrasta, o playhead segue o mouse (CSS var na própria linha do tempo).
    onScrub: (seconds) => {
      const el = timeline.current;
      if (!el) return;
      if (seconds === null || !(duration > 0)) el.style.removeProperty('--progress');
      else el.style.setProperty('--progress', String(seconds / duration));
    },
  });

  const mark = editor.mark;
  useEffect(() => {
    sectionKeysRef.current = { mark };
    return () => {
      sectionKeysRef.current = null;
    };
  }, [sectionKeysRef, mark]);

  return (
    <div ref={root} className={styles.mixer}>
      <header className={styles.header}>
        <SessionCover session={session} size={44} className={styles.cover} />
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
                formatShortDate(session.created_at),
              ].join(' · ')}
            </span>
          </div>
        </div>
        <PresetSelector
          onSave={onSavePreset}
          onManage={onManagePresets}
          presets={presets}
          value={preset}
          onChange={(p) => {
            dispatch({ type: 'preset', preset: p });
          }}
        />
      </header>

      <div className={styles.transport}>
        <Transport engine={engine} variant="bar" />
        <div className={styles.time} aria-label={strings.mixer.time}>
          <span ref={time}>{formatClock(0)}</span>
          <span className={styles.total}> / {formatClock(duration)}</span>
        </div>
        {active && (
          <>
            <span className={styles.divider} />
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
          </>
        )}
        <MetricsBadge metrics={session.metrics} className={styles.metrics} />
        <span className={styles.divider} />
        <ExportPopover
          session={session}
          mixer={mixer}
          open={exportOpen}
          onOpen={onOpenExport}
          onClose={onCloseExport}
        />
      </div>

      <div className={styles.body}>
        <div className={styles.lanesArea}>
          <TimeRuler duration={duration} className={styles.ruler} />
          <div className={styles.lanes}>
            {STEMS.map((stem) => {
              const control = state.stems[stem];
              const name = stemLabel(stem);
              return (
                <section key={stem} className={styles.lane} aria-label={name}>
                  <div className={styles.laneHeader}>
                    <div className={styles.laneTop}>
                      <span className={styles.dot} style={{ background: stemColorVar(stem) }} />
                      <h2 className={styles.stemName}>{name}</h2>
                      <MuteSoloButton
                        kind="mute"
                        size="sm"
                        stem={name}
                        active={control.mute}
                        onToggle={() => {
                          dispatch({ type: 'mute', stem });
                        }}
                      />
                      <MuteSoloButton
                        kind="solo"
                        size="sm"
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
                        onChange={(value) => {
                          dispatch({ type: 'volume', stem, value });
                        }}
                      />
                      <span className={styles.value}>{control.volume}%</span>
                    </div>
                    <div className={styles.controlRow}>
                      <span className={styles.controlLabel}>{strings.mixer.panShort}</span>
                      <PanControl
                        value={control.pan}
                        label={strings.mixer.pan(name)}
                        onChange={(value) => {
                          dispatch({ type: 'pan', stem, value });
                        }}
                      />
                      <span className={styles.value}>{formatPan(control.pan)}</span>
                    </div>
                  </div>
                  <Waveform
                    className={styles.wave}
                    tone={stem}
                    peaks={peaks[stem]?.peaks}
                    muted={control.mute}
                    duration={duration}
                    playhead={false}
                  />
                </section>
              );
            })}
            {/* Loop (o trecho ativo) e playhead atravessam as lanes; clicar ou arrastar move o cursor. */}
            <div ref={timeline} className={styles.timeline} {...handlers}>
              {active && duration > 0 && (
                <div
                  className={styles.loop}
                  style={{
                    left: `${String((active.start_s / duration) * 100)}%`,
                    width: `${String(((active.end_s - active.start_s) / duration) * 100)}%`,
                  }}
                />
              )}
              <div className={styles.playhead} />
            </div>
          </div>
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

      <footer className={styles.hints}>
        {strings.mixer.shortcuts.map(([keys, action]) => (
          <span key={keys}>
            <kbd className={styles.kbd}>{keys}</kbd> {action}
          </span>
        ))}
      </footer>
    </div>
  );
}
