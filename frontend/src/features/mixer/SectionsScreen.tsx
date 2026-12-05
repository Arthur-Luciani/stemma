import { useCallback, useRef } from 'react';

import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { useIsLandscape } from '../../ui/useMediaQuery';
import { SessionCover } from '../session/SessionCover';
import { usePlayhead } from './hooks';
import l from './Landscape.module.css';
import {
  EdgeButtons,
  FineTransport,
  SectionDialogs,
  SectionHint,
  SectionList,
  SectionListHead,
  SectionSummary,
} from './SectionParts';
import { useSectionDialogs } from './sectionDialogs';
import { formatSectionTime } from './sections';
import styles from './SectionsScreen.module.css';
import { VisorWave } from './VisorWave';
import { formatShortClock, type MixerViewProps } from './views';

/**
 * Trechos (`?view=trechos`), no celular (R20, #138): o visor compacto com a onda da música
 * inteira (acesa só no trecho em loop, ou no rascunho do começo até o cursor), o trecho, a lista
 * (o ciclo de três toques da #160, cada linha com a própria onda), Começo aqui / Fim aqui e o
 * transporte fino (−0,1/+0,1 que pausam e aceleram ao segurar). O cursor é livre aqui: tocar na
 * onda move só ele, e o trecho selecionado nunca muda sozinho.
 *
 * O editor (e o loop) é da tela da música (`MixerScreen`): sair daqui (‹ ou o back do Android)
 * mantém o loop; só o rascunho é descartado (ADR 0027). Em pé e deitado é o mesmo componente.
 */
export function SectionsScreen({
  session,
  engine,
  peaks,
  mixer,
  duration,
  sections: editor,
  onBack,
}: Pick<MixerViewProps, 'session' | 'engine' | 'peaks' | 'mixer' | 'duration' | 'sections'> & {
  onBack: () => void;
}) {
  const landscape = useIsLandscape();
  const variant = landscape ? 'slim' : 'phone';
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, formatSectionTime, scrubbing);
  const dialogs = useSectionDialogs();
  const { active, draft } = editor;
  const lit = active
    ? { a: active.start_s, b: active.end_s }
    : draft
      ? { a: draft.start, b: draft.end ?? draft.start }
      : null;
  const position = useCallback(() => engine?.getPosition() ?? 0, [engine]);
  const following = draft !== null && draft.end === null;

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
  const clock = (
    <span className={styles.clock} aria-label={strings.mixer.time}>
      <span ref={time} className={styles.now}>
        {formatSectionTime(0)}
      </span>
      <span className={styles.total}>{strings.sections.of(formatShortClock(duration))}</span>
    </span>
  );
  const wave = (
    <VisorWave
      className={styles.wave}
      peaks={peaks}
      stems={mixer.state.stems}
      duration={duration}
      rows={8}
      lit={lit}
      litTo={following ? position : null}
      label={strings.sections.wave}
      onSeek={(seconds) => engine?.seek(seconds)}
      onScrub={(seconds) => {
        scrubbing.current = seconds !== null;
        const shown = seconds ?? engine?.getPosition() ?? 0;
        if (time.current) time.current.textContent = formatSectionTime(shown);
      }}
    />
  );
  const list = (
    <div className={styles.listWrap}>
      <SectionList
        editor={editor}
        engine={engine}
        peaks={peaks}
        duration={duration}
        variant={variant}
      />
    </div>
  );
  const summary = (
    <SectionSummary
      editor={editor}
      engine={engine}
      variant={variant}
      onEdit={dialogs.openEdit}
      className={landscape ? undefined : styles.summary}
    />
  );
  const edges = (
    <EdgeButtons
      editor={editor}
      variant={variant}
      onName={dialogs.openNew}
      className={landscape ? undefined : styles.edges}
    />
  );

  if (landscape) {
    return (
      <div ref={root} className={cx(l.screen, styles.lScreen)} data-layout="wide">
        <div className={l.top}>
          {back}
          <h1 className={l.heading}>{strings.sections.title}</h1>
          <div className={l.spacer} />
          {clock}
          <FineTransport editor={editor} engine={engine} variant="slim" />
        </div>

        <Frame className={styles.lVisor}>{wave}</Frame>

        <div className={styles.lBottom}>
          <div className={styles.lList}>
            <SectionListHead editor={editor} variant="slim" />
            {list}
          </div>
          <div className={styles.lPanel}>
            {summary}
            <div className={l.spacer} />
            <SectionHint editor={editor} />
            {edges}
          </div>
        </div>
        <SectionDialogs editor={editor} />
      </div>
    );
  }

  return (
    <div ref={root} className={styles.screen} data-layout="wide">
      <div className={styles.top}>
        {back}
        <h1 className={styles.title}>{strings.sections.title}</h1>
        <span className={styles.topSpacer} />
      </div>

      <Frame className={styles.visor}>
        <div className={styles.identity}>
          <SessionCover session={session} size={44} />
          <div className={styles.names}>
            <p className={styles.song}>{session.title}</p>
            <p className={styles.meta}>
              {session.artist} · <span className={styles.mono}>{session.code}</span>
            </p>
          </div>
          {clock}
        </div>
        {wave}
      </Frame>

      {summary}
      <SectionListHead editor={editor} variant="phone" className={styles.listHead} />
      {list}
      <SectionHint editor={editor} className={styles.hint} />
      {edges}
      <FineTransport editor={editor} engine={engine} variant="phone" className={styles.transport} />
      <SectionDialogs editor={editor} />
    </div>
  );
}
