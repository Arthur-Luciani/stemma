import { useCallback, useRef } from 'react';

import type { MixPreset } from '../../api/types';

import { useGoBack } from '../../app/useGoBack';
import { useSwapUrlParam, useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { BottomSheet, SheetAction } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { inertProps } from '../../ui/inert';
import { useMediaQuery } from '../../ui/useMediaQuery';
import { usePresence } from '../../ui/usePresence';
import { SessionCover } from '../session/SessionCover';
import { TrainingHandle } from '../training/TrainingHandle';
import { useClickSettings } from '../training/useClick';
import { useShowStorage } from '../cloud/storage';
import { StorageLink } from '../cloud/StorageMark';
import { useAllPresets } from './allPresets';
import { ClickLane } from './ClickLane';
import { AllPresets } from './AllPresetsSheet';
import { useNudge, usePlayhead } from './hooks';
import { JumpGrid } from './JumpGrid';
import { MixLanes } from './MixLane';
import { PresetKeys } from './PresetKeys';
import { simplePresets } from './presets';
import { useSectionDialogs } from './sectionDialogs';
import {
  EdgeButtons,
  FineTransport,
  SectionDialogs,
  SectionHint,
  SectionList,
  SectionListHead,
  SectionSummary,
} from './SectionParts';
import { formatSectionRange, formatSectionTime, useSectionsQuery } from './sections';
import styles from './SimpleMixer.module.css';
import { Transport } from './Transport';
import { VisorWave } from './VisorWave';
import {
  COVER_PARAM,
  EDIT_PARAM,
  EXPORT_PARAM,
  formatShortClock,
  MIXING_VIEW,
  SECTIONS_VIEW,
  type MixerViewProps,
} from './views';

/** Abaixo desta altura, a onda do visor tem 6 linhas e os stems da Mixagem 82 px (R19). */
const LOW_QUERY = '(max-height: 779px)';

/** ⋯ na URL; escolher troca pelo `export`/`edit` do `MixerScreen` (ou abre o gerenciador). */
const ACTIONS_PARAM = 'acoes';

/**
 * Mixer simples (A), a tela do mixer no celular: visor com moldura (capa, tempo e a onda), 3
 * presets à vista, "Ir para" os trechos e o transporte grande. Feito para ficar na mesinha.
 * "Mixagem" abre o ajuste fino; "Trechos e loop", a tela de Trechos. O loop ligado lá segue aqui
 * (ADR 0027): a onda acende só nele, o cursor fica preso e o "Ir para" segue o ciclo de três
 * toques (#160).
 *
 * Em pé, a **Mixagem** (`?view=mixagem`, R19, ADR 0026) é esta mesma tela com uma parte trocada
 * em 360 ms: o relógio encolhe para o lado do título, o visor fica mais baixo, as teclas baixam
 * de 92 para 64 px, "Mixagem" vira "Todos · N", o ⋯ vira "Salvar" e os 4 stems sobem no lugar do
 * "Ir para". A onda mostra a mixagem pelo brilho, ao vivo. Toda a troca é CSS (`data-view`).
 *
 * Os **Trechos** (`?view=trechos`, R20, #247) são o mesmo estado compacto (`data-compact`): o
 * visor encolhe e as teclas baixam igual à Mixagem, e no lugar dos stems entram, na mesma
 * cadência, o trecho, a lista e as pontas (o ⋯ e o "Salvar" ficam de fora). Só mudam o que a tela
 * faz: o tempo ganha décimos, a onda não prende o cursor (acende o trecho ou o rascunho) e o
 * transporte vira o fino (−0,1/+0,1). O editor dos trechos é da tela da música (`MixerScreen`).
 */
export function SimpleMixer({
  session,
  engine,
  peaks,
  mixer,
  duration,
  sections: editor,
  onOpenMixing,
  onOpenSections,
  onSavePreset,
  view = null,
  onCloseView,
  origin = null,
}: MixerViewProps & {
  onOpenMixing: () => void;
  onOpenSections: () => void;
  /**
   * Em pé: `mixagem` (`?view=mixagem`, os stems no lugar do "Ir para") ou `trechos`
   * (`?view=trechos`, a lista dos trechos); sem ela, o mixer simples.
   */
  view?: typeof MIXING_VIEW | typeof SECTIONS_VIEW | null;
  /** O ‹ da Mixagem e dos Trechos: volta ao mixer. */
  onCloseView?: () => void;
  /** Preset de onde veio o Personalizado (a tecla tracejada na Mixagem e nos Trechos). */
  origin?: MixPreset | null;
}) {
  const mixing = view === MIXING_VIEW;
  const trechos = view === SECTIONS_VIEW;
  // As duas telas compartilham o visor baixo, as teclas pequenas e o "Todos · N".
  const compact = mixing || trechos;
  // Nos Trechos o tempo tem décimos (o cursor anda de 0,1 em 0,1).
  const format = trechos ? formatSectionTime : formatShortClock;
  // Celular baixo (R19-Mixagem-Compacto): a onda cai de 8 para 6 linhas de LED.
  const low = useMediaQuery(LOW_QUERY);
  const goBack = useGoBack('/');
  const showStorage = useShowStorage();
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, format, scrubbing);
  const { state, presets, preset, dispatch } = mixer;
  const { keys, aside } = simplePresets(presets, preset);
  const [actions, openActions, closeActions] = useUrlParam(ACTIONS_PARAM);
  const clickOn = useClickSettings(engine).enabled && session.has_beats === true;
  // A faixa do Clique sai com fade (#230): fica montada até a saída acabar, e só então o "Em loop" volta.
  const clickLineRef = useRef<HTMLDivElement>(null);
  const clickLine = usePresence(clickOn, clickLineRef);
  const swap = useSwapUrlParam();
  const all = useAllPresets();
  // Até o editor carregar a lista (busca nova ao abrir), o Ir para mostra a do cache.
  const cached = useSectionsQuery(session.id, { refetchOnMount: false }).data;
  const sections = editor.sections ?? cached ?? [];
  const { active } = editor;
  // O loop segue pelas telas da música (ADR 0027): a onda acende só nele e o cursor fica preso;
  // tocar fora dá um tranco na saída (o Ir para em loop; na Mixagem, o Desligar).
  const loop = active ? { a: active.start_s, b: active.end_s } : null;
  const [nudging, nudge] = useNudge();
  const dialogs = useSectionDialogs();
  // Nos Trechos o cursor é livre e o rascunho (do começo até o cursor) acende a onda como o loop.
  const { draft } = editor;
  const lit = trechos
    ? active
      ? { a: active.start_s, b: active.end_s }
      : draft
        ? { a: draft.start, b: draft.end ?? draft.start }
        : null
    : loop;
  const position = useCallback(() => engine?.getPosition() ?? 0, [engine]);
  const following = trechos && draft !== null && draft.end === null;

  const applyPreset = (p: (typeof presets)[number]) => {
    dispatch({ type: 'preset', preset: p });
  };
  const jump = (seconds: number) => engine?.seek(seconds);
  const jumps = {
    sections,
    engine,
    loopId: active?.id ?? null,
    nudging,
    // A dica é dos Trechos: o toque aqui não a muda (senão ela apareceria velha lá).
    onPick: (id: string) => editor.tap(id, { hint: false }),
  };
  const toExport = () => {
    swap(ACTIONS_PARAM, EXPORT_PARAM, '1');
  };
  const toEdit = () => {
    swap(ACTIONS_PARAM, EDIT_PARAM, '1');
  };
  const toCover = () => {
    swap(ACTIONS_PARAM, COVER_PARAM, '1');
  };

  const clock = (
    <span ref={time} className={styles.now}>
      {format(0)}
    </span>
  );
  const wave = (
    <VisorWave
      className={styles.wave}
      peaks={peaks}
      stems={state.stems}
      duration={duration}
      rows={low ? (clickOn ? 5 : 6) : clickOn ? 6 : 8}
      lit={lit}
      litTo={following ? position : null}
      lock={trechos ? null : loop}
      label={trechos ? strings.sections.wave : undefined}
      onOutside={nudge}
      onSeek={jump}
      onScrub={(seconds) => {
        scrubbing.current = seconds !== null;
        // Ao soltar ou cancelar, o tempo volta para a posição real (o seek, se houver,
        // vem logo depois e o playhead atualiza).
        const shown = seconds ?? engine?.getPosition() ?? 0;
        if (time.current) time.current.textContent = format(shown);
      }}
    />
  );

  const storageLink = showStorage && <StorageLink storage={session.storage} variant="icon" />;

  const sheets = (
    <>
      <BottomSheet open={actions !== null} onClose={closeActions} label={strings.mixer.simple.more}>
        <div className={styles.sheetActions}>
          <SheetAction icon="ios_share" label={strings.exports.title} onSelect={toExport} />
          <SheetAction icon="edit" label={strings.mixer.editIdentity} onSelect={toEdit} />
          <SheetAction icon="image" label={strings.library.actions.cover} onSelect={toCover} />
        </div>
      </BottomSheet>
      <AllPresets presets={presets} active={preset} onApply={applyPreset} />
    </>
  );

  const custom = preset === null;
  const tagText = aside
    ? aside.kind === 'custom'
      ? strings.mixer.simple.asideCustom
      : compact
        ? strings.mixer.mixing.activeHidden(aside.name)
        : aside.name
    : null;

  return (
    <div
      ref={root}
      className={styles.screen}
      data-view={mixing ? 'mixagem' : trechos ? 'trechos' : 'mixer'}
      data-compact={compact || undefined}
      data-click={clickOn || undefined}
      // A linha "Em loop" abre na Mixagem: as teclas baixam para as faixas caberem (#282).
      data-loop={(mixing && active && !clickLine.mounted) || undefined}
    >
      <div className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={
            mixing
              ? strings.mixer.mixing.back
              : trechos
                ? strings.sections.back
                : strings.mixer.back
          }
          onClick={compact && onCloseView ? onCloseView : goBack}
        />
        {/* Os dois títulos ficam empilhados: o que sai some com fade em vez de trocar de texto. */}
        <div className={styles.headings}>
          <h2 className={cx(styles.heading, styles.headingMixing)} aria-hidden={!mixing}>
            {strings.mixer.mixing.title}
          </h2>
          <h2 className={cx(styles.heading, styles.headingSections)} aria-hidden={!trechos}>
            {strings.sections.title}
          </h2>
        </div>
        <span className={styles.topEnd}>
          <span className={styles.more} aria-hidden={compact || undefined} {...inertProps(compact)}>
            {storageLink}
            <Button
              variant="ghost"
              icon="more_horiz"
              iconOnly
              label={strings.mixer.simple.more}
              onClick={() => {
                openActions('1');
              }}
            />
          </span>
          <button
            type="button"
            className={cx(styles.save, custom && styles.saveReady)}
            aria-label={strings.mixer.mixing.save}
            disabled={!custom}
            onClick={onSavePreset}
            aria-hidden={!mixing || undefined}
            {...inertProps(!mixing)}
          >
            {strings.mixer.mixing.saveShort}
          </button>
        </span>
      </div>

      <div className={styles.visorWrap} data-passage="visor">
        <Frame className={styles.visor}>
          <div className={styles.identity}>
            <SessionCover session={session} size={44} doorTarget />
            <div className={styles.names}>
              <h1 className={styles.title}>{session.title}</h1>
              <p className={styles.meta}>
                {session.artist} · <span className={styles.mono}>{session.code}</span>
              </p>
            </div>
          </div>
          <div className={styles.clockRow} aria-label={strings.mixer.time}>
            {clock}
            <span className={styles.total}>{formatShortClock(duration)}</span>
          </div>
          {wave}
          {/* Na Mixagem não há lista de trechos: o visor mostra o loop e o Desligar (R20). */}
          {clickLine.mounted ? (
            // Com o clique ligado, a faixa Clique ocupa o lugar da linha "Em loop" (as faixas dos
            // stems não encolhem); o loop segue aceso na onda e se desliga em Trechos.
            <div
              ref={clickLineRef}
              className={styles.clickLine}
              data-state={clickLine.closing ? 'closing' : undefined}
              aria-hidden={!mixing || undefined}
              {...inertProps(!mixing)}
            >
              <ClickLane
                click={state.click}
                onVolume={(volume) => {
                  dispatch({ type: 'click', patch: { volume } });
                }}
                onMute={() => {
                  dispatch({ type: 'click', patch: { mute: !state.click.mute } });
                }}
              />
            </div>
          ) : (
            active && (
              <div
                className={styles.loopLine}
                aria-hidden={!mixing || undefined}
                {...inertProps(!mixing)}
              >
                <span className={styles.loopText}>
                  <span className={styles.loopLabel}>{strings.sections.inLoop}</span>
                  <span className={styles.loopName}>
                    {strings.sections.loopLine(active.name, formatSectionRange(active))}
                  </span>
                </span>
                <button
                  type="button"
                  className={cx(styles.link, styles.loopOff, nudging && styles.nudge)}
                  aria-label={strings.sections.loopOffLabel(active.name)}
                  onClick={editor.deactivate}
                >
                  {strings.sections.loopOff}
                </button>
              </div>
            )
          )}
        </Frame>
      </div>

      <div className={styles.presets} data-passage="rise-1">
        <div className={styles.sectionHead}>
          <div className={styles.labelRow}>
            <h2 className={styles.label}>{strings.mixer.simple.presets}</h2>
            {tagText && (
              <span className={styles.aside} role="status">
                {tagText}
              </span>
            )}
          </div>
          <span className={styles.links}>
            <button
              type="button"
              className={styles.link}
              onClick={onOpenMixing}
              aria-hidden={compact || undefined}
              {...inertProps(compact)}
            >
              {strings.mixer.simple.mixing}
            </button>
            <button
              type="button"
              className={styles.link}
              aria-haspopup="dialog"
              onClick={all.open}
              aria-hidden={!compact || undefined}
              {...inertProps(!compact)}
            >
              {strings.mixer.mixing.all(presets.length)}
            </button>
          </span>
        </div>
        <PresetKeys
          className={cx(styles.block, styles.keys)}
          keys={keys}
          value={preset}
          origin={compact ? origin : null}
          onChange={applyPreset}
        />
      </div>

      <div className={styles.swap}>
        <div
          className={styles.jumps}
          data-passage="rise-2"
          aria-hidden={compact || undefined}
          {...inertProps(compact)}
        >
          <div className={styles.sectionHead}>
            <div className={styles.labelRow}>
              <h2 className={styles.label}>{strings.mixer.simple.jumpTo}</h2>
            </div>
            <button type="button" className={styles.link} onClick={onOpenSections}>
              {strings.mixer.simple.sectionsLink}
            </button>
          </div>
          <JumpGrid className={styles.block} {...jumps} />
        </div>
        <div className={styles.stems} aria-hidden={!mixing || undefined} {...inertProps(!mixing)}>
          <MixLanes dense stems={state.stems} dispatch={dispatch} />
        </div>
        {/* Os Trechos: no lugar dos stems, na mesma cadência (o resumo aos 20% da troca, e os
            outros a cada 8%). Sempre montados, como os stems: sem isso nada transitaria. */}
        <div
          className={styles.sections}
          aria-hidden={!trechos || undefined}
          {...inertProps(!trechos)}
        >
          <SectionSummary
            editor={editor}
            engine={engine}
            variant="phone"
            onEdit={dialogs.openEdit}
            className={cx(styles.rise, styles.summary)}
          />
          <SectionListHead
            editor={editor}
            variant="phone"
            className={cx(styles.rise, styles.listHead)}
          />
          <div className={styles.listWrap}>
            <SectionList
              editor={editor}
              engine={engine}
              peaks={peaks}
              duration={duration}
              variant="phone"
              className={styles.rows}
            />
          </div>
          <SectionHint editor={editor} className={cx(styles.rise, styles.hint)} />
          <EdgeButtons
            editor={editor}
            variant="phone"
            onName={dialogs.openNew}
            className={cx(styles.rise, styles.edgeButtons)}
          />
        </div>
      </div>

      {/* O puxador do Treino (#229): em todas as telas da música, logo acima do transporte. */}
      <TrainingHandle session={session} engine={engine} className={styles.pull} />

      <div className={styles.transport} data-passage="rise-3">
        {trechos ? (
          <FineTransport editor={editor} engine={engine} variant="phone" />
        ) : (
          <Transport engine={engine} variant="simple" />
        )}
      </div>
      {trechos && <SectionDialogs editor={editor} />}
      {sheets}
    </div>
  );
}
