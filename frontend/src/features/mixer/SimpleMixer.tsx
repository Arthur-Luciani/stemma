import { useMemo, useRef } from 'react';

import { useGoBack } from '../../app/useGoBack';
import { useSwapUrlParam, useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { BottomSheet, SheetAction } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { Frame } from '../../ui/Frame';
import { SessionCover } from '../session/SessionCover';
import { usePlayhead } from './hooks';
import { JumpGrid } from './JumpGrid';
import { MixWaveform } from './MixWaveform';
import { PresetKeys } from './PresetKeys';
import { simplePresets } from './presets';
import { useSections } from './sections';
import styles from './SimpleMixer.module.css';
import { Transport } from './Transport';
import { EDIT_PARAM, EXPORT_PARAM, formatShortClock, type MixerViewProps } from './views';

/** ⋯ (Exportar e Editar) na URL; escolher troca pelo `export`/`edit` do `MixerScreen`. */
const ACTIONS_PARAM = 'acoes';

/**
 * Mixer simples (A), a tela do mixer no celular em pé: visor com moldura (capa, tempo e a
 * onda sem loop), 3 presets à vista, "Ir para" os trechos e o transporte grande. Feito para
 * ficar na mesinha. "Mixagem" abre o ajuste fino (hoje, as lanes do 1e); "Trechos e loop", a
 * tela de Trechos. Aqui não há loop: ele só existe nos Trechos (ADR 0022).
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
  const goBack = useGoBack('/');
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  usePlayhead(engine, root, time, formatShortClock, scrubbing);
  const { state, presets, preset, dispatch } = mixer;
  const { keys, aside } = simplePresets(presets, preset);
  const [actions, openActions, closeActions] = useUrlParam(ACTIONS_PARAM);
  const swap = useSwapUrlParam();
  const sections = useSections(session.id);
  const marks = useMemo(() => sections.map((s) => s.start_s), [sections]);

  return (
    <div ref={root} className={styles.screen}>
      <div className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.mixer.back}
          onClick={goBack}
        />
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
            <SessionCover session={session} size={44} />
            <div className={styles.names}>
              <h1 className={styles.title}>{session.title}</h1>
              <p className={styles.meta}>
                {session.artist} · <span className={styles.mono}>{session.code}</span>
              </p>
            </div>
          </div>
          <div className={styles.clock} aria-label={strings.mixer.time}>
            <span ref={time} className={styles.now}>
              {formatShortClock(0)}
            </span>
            <span className={styles.total}>{formatShortClock(duration)}</span>
          </div>
          <MixWaveform
            className={styles.wave}
            peaks={peaks}
            stems={state.stems}
            marks={marks}
            duration={duration}
            grip
            label={strings.mixer.simple.wave}
            onSeek={(seconds) => engine?.seek(seconds)}
            onScrub={(seconds) => {
              scrubbing.current = seconds !== null;
              // Ao soltar ou cancelar, o tempo volta para a posição real (o seek, se houver,
              // vem logo depois e o playhead atualiza).
              const shown = seconds ?? engine?.getPosition() ?? 0;
              if (time.current) time.current.textContent = formatShortClock(shown);
            }}
          />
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
      <PresetKeys
        className={styles.block}
        keys={keys}
        value={preset}
        onChange={(p) => {
          dispatch({ type: 'preset', preset: p });
        }}
      />

      <div className={styles.sectionHead}>
        <h2 className={styles.label}>{strings.mixer.simple.jumpTo}</h2>
        <button type="button" className={styles.link} onClick={onOpenSections}>
          {strings.mixer.simple.sectionsLink}
        </button>
      </div>
      <JumpGrid
        className={styles.block}
        sections={sections}
        engine={engine}
        onJump={(seconds) => engine?.seek(seconds)}
      />

      <div className={styles.spacer} />

      <Transport engine={engine} variant="simple" className={styles.transport} />

      <BottomSheet open={actions !== null} onClose={closeActions} label={strings.mixer.simple.more}>
        <div className={styles.sheetActions}>
          <SheetAction
            icon="ios_share"
            label={strings.exports.title}
            onSelect={() => {
              swap(ACTIONS_PARAM, EXPORT_PARAM, '1');
            }}
          />
          <SheetAction
            icon="edit"
            label={strings.mixer.editIdentity}
            onSelect={() => {
              swap(ACTIONS_PARAM, EDIT_PARAM, '1');
            }}
          />
        </div>
      </BottomSheet>
    </div>
  );
}
