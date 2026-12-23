import { MEASURES, PORTS, type Measures, type PortId } from '../../practice/ports/measures';
import type { MicState } from '../../practice/ports/mic';
import type { MidiState } from '../../practice/MidiConnection';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { cx } from '../../ui/cx';
import { MicSettings } from './MicSettings';
import { MidiSettings } from './MidiSettings';
import { PortIcon } from './PortIcon';
import {
  barsFor,
  clock,
  durationSeconds,
  durationText,
  sameDuration,
  stepDuration,
  switchMode,
  type Duration,
} from './settings';
import styles from './SettingsSheet.module.css';

const s = strings.practice.settings;

type Row = keyof typeof s.rows;
const ROWS: readonly Row[] = ['time', 'accent', 'whereHit', 'hand'];

/** O que a porta mede em cada linha do comparativo; `null` é "não medido". */
function cellText(measures: Measures, row: Row): string | null {
  switch (row) {
    case 'time':
      return s.measured;
    case 'accent':
      return measures.accent === 'measured' ? s.accentMeasured : s.accentEstimated;
    case 'whereHit':
      return measures.whereHit ? s.wherePad : null;
    case 'hand':
      // Nenhuma porta sabe qual mão bateu (`hand: false` na declaração).
      return null;
  }
}

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  input: PortId;
  onInput: (port: PortId) => void;
  /** O estado da bateria MIDI (#294). */
  midi: MidiState;
  /** O estado do microfone (#298). */
  mic: MicState;
  bpm: number;
  duration: Duration;
  defaultDuration: Duration;
  onDuration: (d: Duration) => void;
  onResetDuration: () => void;
  onSaveDuration: () => void;
}

/**
 * Ajustes da tela de praticar (#292): a entrada (MIDI ou microfone), com o comparativo do que cada
 * uma mede lido da declaração `measures` das portas, a bateria MIDI (#294) ou o microfone (#298) com a
 * calibração e a duração (compassos ou minutos), que pode
 * valer só nesta tentativa ou virar o padrão.
 */
export function SettingsSheet({
  open,
  onClose,
  input,
  onInput,
  midi,
  mic,
  bpm,
  duration,
  defaultDuration,
  onDuration,
  onResetDuration,
  onSaveDuration,
}: SettingsSheetProps) {
  const once = !sameDuration(duration, defaultDuration);
  const minutes = duration.mode === 'minutes';
  const bars = barsFor(duration, bpm);
  const seconds = durationSeconds(bars, bpm);
  return (
    <BottomSheet open={open} onClose={onClose} label={s.title}>
      <div className={styles.head}>
        <h2 className={styles.title}>{s.title}</h2>
        <button type="button" className={styles.link} onClick={onClose}>
          {s.close}
        </button>
      </div>

      <section className={styles.section}>
        <span className={styles.label} id="practice-input">
          {s.input}
        </span>
        <div role="radiogroup" aria-labelledby="practice-input" className={styles.options}>
          {PORTS.map((port) => (
            <button
              key={port}
              type="button"
              role="radio"
              aria-checked={input === port}
              className={styles.option}
              onClick={() => {
                onInput(port);
              }}
            >
              <span className={styles.radio} aria-hidden="true" />
              <PortIcon port={port} />
              <span className={styles.optionText}>
                <span className={styles.optionName}>{strings.practice.ports[port].name}</span>
                <span className={styles.optionDesc}>
                  {port === 'midi' && midi.kind === 'connected'
                    ? strings.practice.midi.connectedDesc(midi.name)
                    : strings.practice.ports[port].desc}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className={cx(styles.section, styles.plain)}>
        <span className={styles.label}>{s.measuresTitle}</span>
        <div role="table" aria-label={s.measuresTitle} className={styles.table}>
          <div role="row" className={cx(styles.tr, styles.thead)}>
            <span role="columnheader" />
            {PORTS.map((port) => (
              <span
                key={port}
                role="columnheader"
                aria-current={input === port ? 'true' : undefined}
                className={cx(styles.th, input === port && styles.current)}
              >
                {strings.practice.ports[port].name}
              </span>
            ))}
          </div>
          {ROWS.map((row) => (
            <div key={row} role="row" className={styles.tr}>
              <b role="rowheader" className={styles.rowHead}>
                {s.rows[row]}
              </b>
              {PORTS.map((port) => {
                const text = cellText(MEASURES[port], row);
                return (
                  <span
                    key={port}
                    role="cell"
                    className={cx(styles.td, input !== port && styles.dim)}
                  >
                    {text ?? <span className={styles.notMeasured}>{s.notMeasured}</span>}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <p className={styles.note}>{s.note}</p>
      </section>

      {input === 'midi' && <MidiSettings portState={midi} />}
      {input === 'microphone' && <MicSettings portState={mic} />}

      <section className={styles.section}>
        <span className={styles.durationHead}>
          <span className={styles.durationTitle}>{s.duration}</span>
          <span className={styles.durationDesc}>
            {s.durationDefault(durationText(defaultDuration))}
          </span>
        </span>
        <span className={styles.segment} role="group" aria-label={s.duration}>
          {(['minutes', 'bars'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={styles.segmentKey}
              aria-pressed={duration.mode === mode}
              onClick={() => {
                onDuration(switchMode(duration, mode, bpm));
              }}
            >
              {mode === 'minutes' ? s.byTime : s.byBars}
            </button>
          ))}
        </span>
        <span className={styles.stepper}>
          <button
            type="button"
            className={styles.step}
            aria-label={s.durationDown}
            onClick={() => {
              onDuration(stepDuration(duration, -1));
            }}
          >
            −
          </button>
          <span className={styles.value} aria-live="polite">
            <span className={styles.valueNum}>
              {minutes
                ? strings.practice.rudiment.minutesValue(clock(duration.minutes * 60))
                : bars}
            </span>
            <span className={styles.valueSub}>
              {minutes
                ? strings.practice.rudiment.atBpm(strings.practice.rudiment.barsCount(bars), bpm)
                : `${strings.practice.rudiment.barsWord(bars)}, ${strings.practice.rudiment.atBpm(clock(seconds), bpm)}`}
            </span>
          </span>
          <button
            type="button"
            className={styles.step}
            aria-label={s.durationUp}
            onClick={() => {
              onDuration(stepDuration(duration, 1));
            }}
          >
            +
          </button>
        </span>
        {once && (
          <span className={styles.once}>
            <span className={styles.onceText}>{s.onceOnly}</span>
            <span className={styles.onceActions}>
              <button type="button" className={styles.link} onClick={onResetDuration}>
                {s.backToDefault}
              </button>
              <button type="button" className={styles.link} onClick={onSaveDuration}>
                {s.saveDefault}
              </button>
            </span>
          </span>
        )}
      </section>
    </BottomSheet>
  );
}
