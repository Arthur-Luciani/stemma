import { useMemo, useRef } from 'react';

import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { useIsLandscape } from '../../ui/useMediaQuery';
import { usePlaybackState, usePlayhead } from './hooks';
import l from './Landscape.module.css';
import { MixWaveform } from './MixWaveform';
import { SectionDialog, SectionEdges, SectionList, SectionMap, SectionRuler } from './SectionParts';
import { formatSectionRange, formatSectionTime } from './sections';
import styles from './SectionsScreen.module.css';
import { Transport } from './Transport';
import { useSectionEditor } from './useSectionEditor';
import { SECTION_EDIT_PARAM, type MixerViewProps } from './views';

/**
 * Trechos (`?view=trechos`), no celular: a lista (tocar = loop), o visor com a onda inteira e
 * fixa (arrastar move só o cursor), Marcar aqui e ±0,1. O loop só existe aqui: sair (‹ ou o
 * back do Android) desmonta o editor, e o loop termina (ADR 0022).
 *
 * Em pé: mapa, lista, visor e o transporte no pé. Deitado (#84): o transporte no topo, a onda
 * na largura toda com a régua dos trechos, e embaixo a lista e o ajuste de A/B. O editor fica
 * acima dos dois layouts: girar não desliga o loop nem troca o trecho ativo.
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
  const landscape = useIsLandscape();
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, formatSectionTime, scrubbing);
  const playback = usePlaybackState(engine);
  const playing = playback === 'playing' || playback === 'buffering';
  const editor = useSectionEditor(session.id, engine, duration);
  const { sections, active } = editor;
  const marks = useMemo(() => (sections ?? []).map((s) => s.start_s), [sections]);
  // O diálogo de editar o trecho fica na URL: o back do Android o fecha (#109).
  const [editParam, openEdit, closeEdit] = useUrlParam(SECTION_EDIT_PARAM);
  const editing = editParam !== null;

  const back = (
    <Button
      variant="ghost"
      icon="chevron_left"
      iconOnly
      label={strings.sections.back}
      className={landscape ? l.back : undefined}
      onClick={onBack}
    />
  );
  const editButton = active && (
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
  );
  const list =
    sections && sections.length === 0 ? (
      <p className={styles.empty}>{strings.sections.empty}</p>
    ) : (
      <SectionList
        sections={sections ?? []}
        activeId={active?.id ?? null}
        onToggle={editor.toggle}
        variant={landscape ? 'pc' : 'phone'}
      />
    );
  const wave = (
    <MixWaveform
      className={landscape ? styles.lWave : styles.wave}
      peaks={peaks}
      stems={mixer.state.stems}
      loop={active ? { a: active.start_s, b: active.end_s } : null}
      marks={landscape ? marks : undefined}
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
  );
  const hint = (
    <p className={styles.hint} aria-live="polite">
      {active ? editor.hint : strings.sections.noActive}
    </p>
  );
  const edges = active && (
    <SectionEdges section={active} onMark={editor.mark} onNudge={editor.nudge} />
  );
  const dialog = editing && active && (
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
  );

  if (landscape) {
    return (
      <div ref={root} className={l.screen} data-layout="wide">
        <div className={l.top}>
          {back}
          <h1 className={l.heading}>{strings.sections.title}</h1>
          <span ref={time} className={cx(l.clock, styles.lNow)} aria-label={strings.mixer.time}>
            {formatSectionTime(0)}
          </span>
          <div className={l.spacer} />
          <span className={cx(styles.loopBadge, active && styles.loopBadgeOn)} role="status">
            {active
              ? strings.sections.loopBadge(formatSectionRange(active))
              : strings.sections.noLoop}
          </span>
          <Transport engine={engine} variant="slim" className={styles.lTransport} />
        </div>

        <Frame className={styles.lVisor}>
          {wave}
          <SectionRuler
            sections={sections ?? []}
            activeId={active?.id ?? null}
            duration={duration}
          />
        </Frame>

        <div className={styles.lBottom}>
          <div className={styles.lListColumn}>
            <div className={styles.lList}>{list}</div>
            <Button
              variant="secondary"
              icon="add"
              disabled={editor.creating || sections === null}
              onClick={editor.create}
            >
              {strings.sections.create}
            </Button>
          </div>
          <div className={styles.lEdges}>
            {active && (
              <div className={styles.lAdjust}>
                <h2 className={styles.lAdjustTitle}>{strings.sections.adjust(active.name)}</h2>
                {editButton}
              </div>
            )}
            {hint}
            {edges}
          </div>
        </div>
        {dialog}
      </div>
    );
  }

  return (
    <div ref={root} className={styles.screen} data-layout="wide">
      <div className={styles.top}>
        {back}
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

      <div className={styles.listWrap}>{list}</div>

      <div className={styles.visorWrap}>
        <Frame className={styles.visor}>
          <div className={styles.visorHead}>
            <h2 className={styles.activeName}>{active?.name ?? session.title}</h2>
            {editButton || <span className={styles.whole}>{strings.sections.wholeSong}</span>}
          </div>
          {wave}
          {hint}
          {edges}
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
      {dialog}
    </div>
  );
}
