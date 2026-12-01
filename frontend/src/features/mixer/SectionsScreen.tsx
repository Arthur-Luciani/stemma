import { useRef } from 'react';

import { useUrlParam } from '../../app/useUrlParam';

import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { Frame } from '../../ui/Frame';
import { usePlaybackState, usePlayhead } from './hooks';
import { MixWaveform } from './MixWaveform';
import { SectionDialog, SectionEdges, SectionList, SectionMap } from './SectionParts';
import { formatSectionRange, formatSectionTime } from './sections';
import styles from './SectionsScreen.module.css';
import { Transport } from './Transport';
import { useSectionEditor } from './useSectionEditor';
import { SECTION_EDIT_PARAM, type MixerViewProps } from './views';

/**
 * Trechos (`?view=trechos`), no celular: mapa da música, a lista (tocar = loop), o visor com
 * a onda inteira e fixa (arrastar move só o cursor), Marcar aqui e ±0,1. O loop só existe
 * aqui: sair (‹ ou o back do Android) desmonta o editor, e o loop termina (ADR 0022).
 */
export function SectionsScreen({
  session,
  engine,
  peaks,
  mixer,
  duration,
  onBack,
}: Pick<MixerViewProps, 'session' | 'engine' | 'peaks' | 'mixer' | 'duration'> & {
  onBack: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, formatSectionTime, scrubbing);
  const playback = usePlaybackState(engine);
  const playing = playback === 'playing' || playback === 'buffering';
  const editor = useSectionEditor(session.id, engine, duration);
  const { sections, active } = editor;
  // O diálogo de editar o trecho fica na URL: o back do Android o fecha (#109).
  const [editParam, openEdit, closeEdit] = useUrlParam(SECTION_EDIT_PARAM);
  const editing = editParam !== null;

  return (
    <div ref={root} className={styles.screen}>
      <div className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.sections.back}
          onClick={onBack}
        />
        <h1 className={styles.title}>{strings.sections.title}</h1>
        <Button
          variant="secondary"
          icon="add"
          disabled={editor.creating || sections === null}
          onClick={editor.create}
        >
          {strings.sections.create}
        </Button>
      </div>

      <SectionMap
        className={styles.map}
        sections={sections ?? []}
        activeId={active?.id ?? null}
        duration={duration}
        onJump={editor.jumpTo}
      />

      <div className={styles.listWrap}>
        {sections && sections.length === 0 ? (
          <p className={styles.empty}>{strings.sections.empty}</p>
        ) : (
          <SectionList
            sections={sections ?? []}
            activeId={active?.id ?? null}
            onToggle={editor.toggle}
          />
        )}
      </div>

      <div className={styles.visorWrap}>
        <Frame className={styles.visor}>
          <div className={styles.visorHead}>
            <h2 className={styles.activeName}>{active?.name ?? session.title}</h2>
            {active ? (
              <Button
                variant="ghost"
                size="sm"
                icon="edit"
                iconOnly
                label={strings.sections.edit(active.name)}
                onClick={() => {
                  openEdit('1');
                }}
              />
            ) : (
              <span className={styles.whole}>{strings.sections.wholeSong}</span>
            )}
          </div>
          <MixWaveform
            className={styles.wave}
            peaks={peaks}
            stems={mixer.state.stems}
            loop={active ? { a: active.start_s, b: active.end_s } : null}
            markers
            grip
            duration={duration}
            label={strings.sections.wave}
            onSeek={(seconds) => engine?.seek(seconds)}
            onScrub={(seconds) => {
              scrubbing.current = seconds !== null;
              const shown = seconds ?? engine?.getPosition() ?? 0;
              if (time.current) time.current.textContent = formatSectionTime(shown);
            }}
          />
          <p className={styles.hint} aria-live="polite">
            {active ? editor.hint : strings.sections.noActive}
          </p>
          {active && <SectionEdges section={active} onMark={editor.mark} onNudge={editor.nudge} />}
        </Frame>
      </div>

      <div className={styles.spacer} />

      <div className={styles.bottom}>
        <div className={styles.clock} aria-label={strings.mixer.time}>
          <span ref={time} className={styles.now}>
            {formatSectionTime(0)}
          </span>
          <span className={styles.note}>
            {playing ? strings.sections.nowPlaying : strings.sections.nowPaused}
            {active ? ` · ${strings.sections.inLoop(formatSectionRange(active))}` : ''}
          </span>
        </div>
        <Transport engine={engine} variant="compact" />
      </div>

      {editing && active && (
        <SectionDialog
          section={active}
          onClose={closeEdit}
          onRename={(name) => {
            editor.rename(active.id, name);
          }}
          onRemove={() => {
            editor.remove(active.id);
          }}
        />
      )}
    </div>
  );
}
