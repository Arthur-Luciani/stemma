import type { DrumSetupState } from '../../practice/DrumSetup';
import type { MidiState } from '../../practice/MidiConnection';
import { MEASURES, PORTS, type Measures, type PortId } from '../../practice/ports/measures';
import type { MicState } from '../../practice/ports/mic';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { cx } from '../../ui/cx';
import { MicSettings } from './MicSettings';
import { MidiSettings } from './MidiSettings';
import { PortIcon } from './PortIcon';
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
  /** A conexão com a bateria (#294) e o preparo dela (#334). */
  midi: MidiState;
  setup: DrumSetupState;
  /** O estado do microfone (#298). */
  mic: MicState;
}

/**
 * Ajustes da tela de praticar (#292): só a entrada, como no protótipo. MIDI ou microfone, o estado e
 * a calibração da escolhida, e o comparativo do que cada uma mede, lido da declaração `measures`.
 * A duração fica no visor da tela de praticar.
 */
export function SettingsSheet({
  open,
  onClose,
  input,
  onInput,
  midi,
  setup,
  mic,
}: SettingsSheetProps) {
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

      {input === 'midi' ? (
        <MidiSettings portState={midi} setupState={setup} />
      ) : (
        <MicSettings portState={mic} />
      )}

      <section className={styles.section}>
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
    </BottomSheet>
  );
}
