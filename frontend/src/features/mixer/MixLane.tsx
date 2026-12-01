import type { Stem } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import { STEMS, stemColorVar } from '../../audio/stems';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Fader } from './Fader';
import styles from './MixLane.module.css';
import { formatPan, type MixerAction, type StemsMix } from './mixState';
import { MuteSoloButton } from './MuteSoloButton';
import { PanControl } from './PanControl';
import { stemLabel } from './views';

/** `?pan=<stem>`: a gaveta do pan. */
export const PAN_PARAM = 'pan';

export type LaneAction = Extract<MixerAction, { type: 'volume' | 'pan' | 'mute' | 'solo' }>;

const isStem = (value: string | null): value is Stem =>
  value !== null && (STEMS as readonly string[]).includes(value);

interface MixLanesProps {
  stems: StemsMix;
  dispatch: (action: LaneAction) => void;
  className?: string;
}

/**
 * As 4 faixas da Mixagem e do editor de presets (celular em pé): cor, nome, valor, M · S · pan
 * numa linha e o fader inteiro embaixo. O pan abre uma gaveta (`?pan=<stem>`).
 */
export function MixLanes({ stems, dispatch, className }: MixLanesProps) {
  const [panParam, openPan, closePan] = useUrlParam(PAN_PARAM);
  const panStem = isStem(panParam) ? panParam : null;
  const anySolo = STEMS.some((stem) => stems[stem].solo);

  return (
    <>
      <div className={cx(styles.lanes, className)}>
        {STEMS.map((stem) => (
          <Lane
            key={stem}
            stem={stem}
            control={stems[stem]}
            silent={anySolo && !stems[stem].solo}
            onVolume={(value) => {
              dispatch({ type: 'volume', stem, value });
            }}
            onMute={() => {
              dispatch({ type: 'mute', stem });
            }}
            onSolo={() => {
              dispatch({ type: 'solo', stem });
            }}
            onOpenPan={() => {
              openPan(stem);
            }}
          />
        ))}
      </div>

      <BottomSheet
        open={panStem !== null}
        onClose={closePan}
        label={panStem ? strings.mixer.panFine(stemLabel(panStem)) : ''}
      >
        {panStem && (
          <div className={styles.panSheet}>
            <div className={styles.panHead}>
              <h2 className={styles.sheetTitle}>{strings.mixer.panFine(stemLabel(panStem))}</h2>
              <span className={styles.panValue}>{formatPan(stems[panStem].pan)}</span>
            </div>
            <PanControl
              variant="wide"
              className={styles.panSlider}
              value={stems[panStem].pan}
              label={strings.mixer.pan(stemLabel(panStem))}
              onChange={(value) => {
                dispatch({ type: 'pan', stem: panStem, value });
              }}
            />
            <div className={styles.panScale} aria-hidden="true">
              <span>{strings.mixer.mixing.panLeft}</span>
              <span>{strings.mixer.mixing.panMid}</span>
              <span>{strings.mixer.mixing.panRight}</span>
            </div>
            <div className={styles.panActions}>
              <Button
                variant="secondary"
                block
                onClick={() => {
                  dispatch({ type: 'pan', stem: panStem, value: 0 });
                }}
              >
                {strings.mixer.mixing.panCenter}
              </Button>
              <Button variant="primary" block onClick={closePan}>
                {strings.mixer.mixing.panDone}
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>
    </>
  );
}

interface LaneProps {
  stem: Stem;
  control: StemsMix[Stem];
  /** Fora de um solo de outro stem ("calado"). */
  silent: boolean;
  onVolume: (value: number) => void;
  onMute: () => void;
  onSolo: () => void;
  onOpenPan: () => void;
}

/** Uma faixa: cor, nome, valor, M · S · pan numa linha e o fader inteiro embaixo. */
function Lane({ stem, control, silent, onVolume, onMute, onSolo, onOpenPan }: LaneProps) {
  const name = stemLabel(stem);
  const quiet = control.mute || silent;
  const pan = formatPan(control.pan);
  return (
    <section className={cx(styles.lane, quiet && styles.quiet)} aria-label={name}>
      <div className={styles.laneTop}>
        <span className={styles.chip} style={{ '--stem': stemColorVar(stem) } as never} />
        <h3 className={styles.stemName}>{name}</h3>
        <span className={styles.value}>
          {control.mute
            ? strings.mixer.mixing.muted
            : silent
              ? strings.mixer.mixing.silenced
              : `${String(control.volume)}%`}
        </span>
        <MuteSoloButton
          kind="mute"
          size="lane"
          stem={name}
          active={control.mute}
          onToggle={onMute}
        />
        <MuteSoloButton
          kind="solo"
          size="lane"
          stem={name}
          active={control.solo}
          onToggle={onSolo}
        />
        <button
          type="button"
          className={styles.pan}
          aria-label={strings.mixer.mixing.panOpen(name, pan)}
          aria-haspopup="dialog"
          onClick={onOpenPan}
        >
          <span className={styles.panLabel} aria-hidden="true">
            {strings.mixer.mixing.panShort}
          </span>
          <span aria-hidden="true">{pan}</span>
        </button>
      </div>
      <Fader
        size="lane"
        value={control.volume}
        label={strings.mixer.volume(name)}
        color={stemColorVar(stem)}
        silent={quiet}
        onChange={(value) => {
          onVolume(Math.round(value));
        }}
      />
    </section>
  );
}
