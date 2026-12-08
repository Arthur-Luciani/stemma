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
import { Menu } from '../../ui/Menu';
import { useIsLandscape, useMediaQuery } from '../../ui/useMediaQuery';
import { SessionCover } from '../session/SessionCover';
import { useShowStorage } from '../cloud/storage';
import { StorageLink } from '../cloud/StorageMark';
import { useAllPresets } from './allPresets';
import { AllPresets, AllPresetsKey } from './AllPresetsSheet';
import { useNudge, usePlayhead } from './hooks';
import { JumpGrid, JumpList } from './JumpGrid';
import l from './Landscape.module.css';
import { MixLanes } from './MixLane';
import { PresetKeys } from './PresetKeys';
import { simplePresets } from './presets';
import { usePresetsNav } from './presetsNav';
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
 *
 * Deitado (#84), o mesmo componente troca de layout: "Trechos e loop", "Mixagem" e o ⋯ no topo;
 * o visor e o transporte à esquerda; os presets 2×2 com "Todos · N" e o "Ir para" em lista à
 * direita. As gavetas (⋯, Todos, Ir para) seguem na URL e continuam abertas ao girar.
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
  const landscape = useIsLandscape();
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
  const swap = useSwapUrlParam();
  const nav = usePresetsNav();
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

  const back = (
    <Button
      variant="ghost"
      icon="chevron_left"
      iconOnly
      label={strings.mixer.back}
      className={landscape ? l.back : undefined}
      onClick={goBack}
    />
  );
  const clock = (
    <span ref={time} className={landscape ? l.now : styles.now}>
      {formatShortClock(0)}
    </span>
  );
  const wave = (
    <VisorWave
      className={landscape ? l.wave : styles.wave}
      peaks={peaks}
      stems={state.stems}
      duration={duration}
      rows={landscape ? undefined : low ? 6 : 8}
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
      {/* Em pé, o ⋯ é uma gaveta; deitado, o menu do topo (mesmo `?acoes=1`). */}
      {!landscape && (
        <BottomSheet
          open={actions !== null}
          onClose={closeActions}
          label={strings.mixer.simple.more}
        >
          <div className={styles.sheetActions}>
            <SheetAction icon="ios_share" label={strings.exports.title} onSelect={toExport} />
            <SheetAction icon="edit" label={strings.mixer.editIdentity} onSelect={toEdit} />
            <SheetAction icon="image" label={strings.library.actions.cover} onSelect={toCover} />
          </div>
        </BottomSheet>
      )}
      <AllPresets presets={presets} active={preset} onApply={applyPreset} />
    </>
  );

  if (landscape) {
    return (
      <div ref={root} className={l.screen} data-layout="wide">
        <div className={l.top}>
          {back}
          <SessionCover session={session} size={32} doorTarget />
          <div className={l.names}>
            <h1 className={l.title}>{session.title}</h1>
            <p className={l.meta}>{session.artist}</p>
          </div>
          {storageLink}
          <button type="button" className={l.topButton} onClick={onOpenSections}>
            {strings.mixer.simple.sectionsLink}
          </button>
          <button type="button" className={l.topButton} onClick={onOpenMixing}>
            {strings.mixer.simple.mixing}
          </button>
          <Menu
            icon="more_horiz"
            label={strings.mixer.simple.more}
            open={actions !== null}
            onOpenChange={(open) => {
              if (open) openActions('1');
              else closeActions();
            }}
            items={[
              { icon: 'ios_share', label: strings.exports.title, onSelect: toExport },
              {
                icon: 'tune',
                label: strings.mixer.preset.manage,
                onSelect: () => {
                  nav.open(undefined, ACTIONS_PARAM);
                },
              },
              { icon: 'edit', label: strings.mixer.editIdentity, onSelect: toEdit },
              { icon: 'image', label: strings.library.actions.cover, onSelect: toCover },
            ]}
          />
        </div>

        <div className={l.body}>
          <div className={l.main}>
            <div className={l.visorWrap}>
              <Frame className={l.visor}>
                <div className={l.visorClock} aria-label={strings.mixer.time}>
                  {clock}
                  <span className={l.total}>/ {formatShortClock(duration)}</span>
                  <span className={cx(l.dim, l.note)} role="status">
                    {preset ? preset.name : strings.mixer.preset.custom}
                  </span>
                </div>
                {wave}
              </Frame>
            </div>
            <Transport engine={engine} variant="wide" />
          </div>

          <div className={l.side}>
            <PresetKeys
              size="sm"
              keys={keys}
              value={preset}
              onChange={applyPreset}
              extra={<AllPresetsKey count={presets.length} onOpen={all.open} />}
            />
            <div className={l.sideHead}>
              <h2 className={l.label}>{strings.mixer.simple.jumpTo}</h2>
              <span className={l.dim}>{strings.mixer.simple.jumpCount(sections.length)}</span>
            </div>
            <JumpList className={l.jumps} {...jumps} />
          </div>
        </div>
        {sheets}
      </div>
    );
  }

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
      data-layout="wide"
      data-view={mixing ? 'mixagem' : 'mixer'}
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
          {active && (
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
      </div>

      <div className={styles.transport} data-passage="rise-3">
        <Transport engine={engine} variant="simple" />
      </div>
      {sheets}
    </div>
  );
}
