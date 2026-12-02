import { useMemo, useRef } from 'react';

import { useGoBack } from '../../app/useGoBack';
import { useSwapUrlParam, useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { BottomSheet, SheetAction } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Frame } from '../../ui/Frame';
import { Menu } from '../../ui/Menu';
import { useIsLandscape } from '../../ui/useMediaQuery';
import { SessionCover } from '../session/SessionCover';
import { useAllPresets } from './allPresets';
import { AllPresets, AllPresetsKey } from './AllPresetsSheet';
import { usePlayhead } from './hooks';
import { JumpGrid, JumpList } from './JumpGrid';
import l from './Landscape.module.css';
import { MixWaveform } from './MixWaveform';
import { PresetKeys } from './PresetKeys';
import { simplePresets } from './presets';
import { usePresetsNav } from './presetsNav';
import { useSections } from './sections';
import styles from './SimpleMixer.module.css';
import { Transport } from './Transport';
import {
  COVER_PARAM,
  EDIT_PARAM,
  EXPORT_PARAM,
  formatShortClock,
  type MixerViewProps,
} from './views';

/** ⋯ na URL; escolher troca pelo `export`/`edit` do `MixerScreen` (ou abre o gerenciador). */
const ACTIONS_PARAM = 'acoes';

/**
 * Mixer simples (A), a tela do mixer no celular: visor com moldura (capa, tempo e a onda sem
 * loop), 3 presets à vista, "Ir para" os trechos e o transporte grande. Feito para ficar na
 * mesinha. "Mixagem" abre o ajuste fino; "Trechos e loop", a tela de Trechos. Aqui não há loop:
 * ele só existe nos Trechos (ADR 0022).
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
  onOpenMixing,
  onOpenSections,
}: MixerViewProps & { onOpenMixing: () => void; onOpenSections: () => void }) {
  const landscape = useIsLandscape();
  const goBack = useGoBack('/');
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
  const sections = useSections(session.id);
  const marks = useMemo(() => sections.map((s) => s.start_s), [sections]);

  const applyPreset = (p: (typeof presets)[number]) => {
    dispatch({ type: 'preset', preset: p });
  };
  const jump = (seconds: number) => engine?.seek(seconds);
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
    <MixWaveform
      className={landscape ? l.wave : styles.wave}
      peaks={peaks}
      stems={state.stems}
      marks={marks}
      duration={duration}
      grip
      label={strings.mixer.simple.wave}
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
            <JumpList className={l.jumps} sections={sections} engine={engine} onJump={jump} />
          </div>
        </div>
        {sheets}
      </div>
    );
  }

  return (
    <div ref={root} className={styles.screen} data-layout="wide">
      <div className={styles.top}>
        {back}
        <Button
          variant="ghost"
          icon="more_horiz"
          iconOnly
          label={strings.mixer.simple.more}
          onClick={() => {
            openActions('1');
          }}
        />
      </div>

      <div className={styles.visorWrap}>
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
          <div className={styles.clock} aria-label={strings.mixer.time}>
            {clock}
            <span className={styles.total}>{formatShortClock(duration)}</span>
          </div>
          {wave}
        </Frame>
      </div>

      <div className={styles.sectionHead}>
        <div className={styles.labelRow}>
          <h2 className={styles.label}>{strings.mixer.simple.presets}</h2>
          {aside && (
            <span className={styles.aside} role="status">
              {aside.kind === 'custom' ? strings.mixer.simple.asideCustom : aside.name}
            </span>
          )}
        </div>
        <button type="button" className={styles.link} onClick={onOpenMixing}>
          {strings.mixer.simple.mixing}
        </button>
      </div>
      <PresetKeys className={styles.block} keys={keys} value={preset} onChange={applyPreset} />

      <div className={styles.sectionHead}>
        <h2 className={styles.label}>{strings.mixer.simple.jumpTo}</h2>
        <button type="button" className={styles.link} onClick={onOpenSections}>
          {strings.mixer.simple.sectionsLink}
        </button>
      </div>
      <JumpGrid className={styles.block} sections={sections} engine={engine} onJump={jump} />

      <div className={styles.spacer} />

      <Transport engine={engine} variant="simple" className={styles.transport} />
      {sheets}
    </div>
  );
}
