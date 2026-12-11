import { useRef } from 'react';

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
import { SessionCover } from '../session/SessionCover';
import { useClickSettings } from '../training/useClick';
import { TrainingButton } from '../training/TrainingButton';
import { TrainingSheet } from '../training/TrainingDialogs';
import { TRAINING_PARAM } from '../training/training';
import { useTrainingSummary } from '../training/useTraining';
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
import { formatSectionRange, useSectionsQuery } from './sections';
import styles from './SimpleMixer.module.css';
import { Transport } from './Transport';
import { VisorWave } from './VisorWave';
import {
  COVER_PARAM,
  EDIT_PARAM,
  EXPORT_PARAM,
  formatShortClock,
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
  mixing = false,
  onCloseMixing,
  origin = null,
}: MixerViewProps & {
  onOpenMixing: () => void;
  onOpenSections: () => void;
  /** Em pé: a Mixagem (`?view=mixagem`), a mesma tela com os stems no lugar do "Ir para". */
  mixing?: boolean;
  onCloseMixing?: () => void;
  /** Preset de onde veio o Personalizado (a tecla tracejada na Mixagem). */
  origin?: MixPreset | null;
}) {
  // Celular baixo (R19-Mixagem-Compacto): a onda cai de 8 para 6 linhas de LED.
  const low = useMediaQuery(LOW_QUERY);
  const goBack = useGoBack('/');
  const showStorage = useShowStorage();
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, formatShortClock, scrubbing);
  const { state, presets, preset, dispatch } = mixer;
  const { keys, aside } = simplePresets(presets, preset);
  const [actions, openActions, closeActions] = useUrlParam(ACTIONS_PARAM);
  const [training, openTraining, closeTraining] = useUrlParam(TRAINING_PARAM);
  const trainingSummary = useTrainingSummary(session, engine);
  const clickOn = useClickSettings(engine).enabled && session.has_beats === true;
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
      {formatShortClock(0)}
    </span>
  );
  const wave = (
    <VisorWave
      className={styles.wave}
      peaks={peaks}
      stems={state.stems}
      duration={duration}
      rows={low ? (clickOn ? 5 : 6) : clickOn ? 6 : 8}
      lit={loop}
      lock={loop}
      onOutside={nudge}
      onSeek={jump}
      onScrub={(seconds) => {
        scrubbing.current = seconds !== null;
        // Ao soltar ou cancelar, o tempo volta para a posição real (o seek, se houver,
        // vem logo depois e o playhead atualiza).
        const shown = seconds ?? engine?.getPosition() ?? 0;
        if (time.current) time.current.textContent = formatShortClock(shown);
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
      <TrainingSheet
        session={session}
        engine={engine}
        open={training !== null}
        onClose={closeTraining}
      />
    </>
  );

  const custom = preset === null;
  const tagText = aside
    ? aside.kind === 'custom'
      ? strings.mixer.simple.asideCustom
      : mixing
        ? strings.mixer.mixing.activeHidden(aside.name)
        : aside.name
    : null;

  return (
    <div
      ref={root}
      className={styles.screen}
      data-view={mixing ? 'mixagem' : 'mixer'}
      data-click={clickOn || undefined}
    >
      <div className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={mixing ? strings.mixer.mixing.back : strings.mixer.back}
          onClick={mixing && onCloseMixing ? onCloseMixing : goBack}
        />
        <h2 className={styles.heading} aria-hidden={!mixing}>
          {strings.mixer.mixing.title}
        </h2>
        <span className={styles.topEnd}>
          <span className={styles.more} aria-hidden={mixing || undefined} {...inertProps(mixing)}>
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
          {clickOn ? (
            // Com o clique ligado, a faixa Clique ocupa o lugar da linha "Em loop" (as faixas dos
            // stems não encolhem); o loop segue aceso na onda e se desliga em Trechos.
            <div
              className={styles.clickLine}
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
              aria-hidden={mixing || undefined}
              {...inertProps(mixing)}
            >
              {strings.mixer.simple.mixing}
            </button>
            <button
              type="button"
              className={styles.link}
              aria-haspopup="dialog"
              onClick={all.open}
              aria-hidden={!mixing || undefined}
              {...inertProps(!mixing)}
            >
              {strings.mixer.mixing.all(presets.length)}
            </button>
          </span>
        </div>
        <PresetKeys
          className={cx(styles.block, styles.keys)}
          keys={keys}
          value={preset}
          origin={mixing ? origin : null}
          onChange={applyPreset}
        />
      </div>

      <div className={styles.swap}>
        <div
          className={styles.jumps}
          data-passage="rise-2"
          aria-hidden={mixing || undefined}
          {...inertProps(mixing)}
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
        {/* Só no mixer: fica no vão sob o "Ir para" e some na Mixagem, que não ganha nada (#212). */}
        <div className={styles.training} aria-hidden={mixing || undefined} {...inertProps(mixing)}>
          <TrainingButton
            variant="simple"
            summary={trainingSummary}
            open={training !== null}
            onClick={() => {
              openTraining('1');
            }}
          />
        </div>
      </div>

      <div className={styles.transport} data-passage="rise-3">
        <Transport engine={engine} variant="simple" />
      </div>
      {sheets}
    </div>
  );
}
