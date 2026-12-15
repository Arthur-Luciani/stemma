import { useState, type KeyboardEvent } from 'react';

import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { ORIGINAL_SPEED_PCT, referenceBpm } from '../../audio/speed';
import { MAX_BPM, MIN_BPM } from '../../lib/tempo';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { isTypingTarget } from '../mixer/shortcuts';
import { ClickSection } from './ClickSection';
import { RampSection } from './RampSection';
import { SpeedKeys } from './SpeedKeys';
import styles from './TrainingPanel.module.css';
import { setUserSpeed } from './training';
import { useSpeedPct, useTempo, type Tempo } from './useTraining';

const t = strings.training;

interface TrainingPanelProps {
  session: Session;
  engine: AudioEngine | null;
  /** O painel está aberto: só então a música sem BPM medido é medida. */
  open: boolean;
  /** PC: as mesmas teclas, a legenda dos atalhos e as dicas do teclado. */
  desktop: boolean;
}

/**
 * O conteúdo do painel Treino em teclas (#212, #249): velocidade, ritmo da música, Clique (com o
 * Tempo 1 que acende) e Subir aos poucos. É o mesmo no celular (gaveta, uma coluna e a área
 * reservada às próximas funções) e no PC (janelinha de 720 px: velocidade e atalhos à esquerda,
 * Clique e rampa à direita).
 */
export function TrainingPanel({ session, engine, open, desktop }: TrainingPanelProps) {
  const tempo = useTempo(session, open);
  const pct = useSpeedPct(engine);
  const bpm = tempo.bpm;

  // A tecla 0 volta ao original (e desliga a rampa) também com o foco dentro da janelinha: os
  // atalhos do mixer ignoram teclas dentro de um diálogo.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code !== 'Digit0' && event.code !== 'Numpad0') return;
    if (isTypingTarget(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    setUserSpeed(engine, ORIGINAL_SPEED_PCT);
  };

  return (
    <div className={cx(styles.panel, desktop && styles.pc)} onKeyDown={onKeyDown}>
      <div className={styles.column}>
        <SpeedKeys engine={engine} pct={pct} bpm={bpm} desktop={desktop} />
        <Rhythm tempo={tempo} desktop={desktop} />
        {desktop && <Legend bpm={bpm} />}
      </div>
      <div className={styles.column}>
        <ClickSection engine={engine} tempo={tempo} desktop={desktop} />
        <RampSection engine={engine} pct={pct} bpm={bpm} desktop={desktop} />
        {!desktop && (
          <div className={styles.future} role="note">
            <strong>{t.future}</strong>
            <span>{t.futureBody}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Os atalhos do Treino na janelinha do PC (#215, #249). */
function Legend({ bpm }: { bpm: number | null }) {
  const l = t.legend;
  return (
    <ul className={styles.legend} aria-label={t.legendAria}>
      <li>
        <kbd>V</kbd> {l.toggle}
      </li>
      <li>
        <kbd>C</kbd> {l.click}
      </li>
      <li>
        <kbd>[</kbd>
        <kbd>]</kbd> {bpm === null ? l.stepPct : l.step}
      </li>
      <li>
        <kbd>0</kbd> {l.original}
      </li>
      <li>
        <kbd>Esc</kbd> {l.close}
      </li>
    </ul>
  );
}

function Rhythm({ tempo, desktop }: { tempo: Tempo; desktop: boolean }) {
  const { bpm, status, measuring } = tempo;
  const [editing, setEditing] = useState(false);
  const unknown = status === 'none' || (status === null && !measuring);
  const value = measuring
    ? t.measuring
    : bpm === null
      ? t.cannotMeasure
      : t.bpmValue(referenceBpm(bpm), status === 'medium');
  const note = status === 'medium' ? t.noteMedium : unknown ? t.noteNone : null;

  if (editing) {
    return (
      <BpmEntry
        initial={bpm}
        saving={tempo.saving}
        onSave={(next) => {
          tempo.save(next);
          setEditing(false);
        }}
        onCancel={() => {
          setEditing(false);
        }}
      />
    );
  }

  return (
    <div className={styles.rhythm}>
      <div className={styles.line}>
        {desktop ? (
          <span>{t.rhythm}</span>
        ) : (
          <span>
            <span className={styles.long}>{t.rhythmLong}</span>
            <span className={styles.short}>{t.rhythm}</span>
          </span>
        )}
        <b className={cx(bpm === null && styles.none)}>{value}</b>
        {!measuring && status !== null && (
          <span className={styles.confidence}>
            <span
              className={cx(
                styles.mark,
                status === 'medium' && styles.markHalf,
                status === 'none' && styles.markNone,
              )}
              aria-hidden="true"
            />
            {t.confidence[status]}
          </span>
        )}
        {!measuring && status !== null && (
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              setEditing(true);
            }}
          >
            {bpm === null ? t.enterBpm : t.fixBpm}
          </button>
        )}
      </div>
      {note && <p className={styles.note}>{note}</p>}
    </div>
  );
}

function BpmEntry({
  initial,
  saving,
  onSave,
  onCancel,
}: {
  initial: number | null;
  saving: boolean;
  onSave: (bpm: number) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial === null ? '' : String(referenceBpm(initial)));
  const parsed = Number(text.replace(',', '.'));
  const valid =
    text.trim() !== '' && Number.isFinite(parsed) && parsed >= MIN_BPM && parsed <= MAX_BPM;
  const submit = () => {
    if (valid && !saving) onSave(parsed);
  };

  return (
    <form
      className={styles.entry}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <label className={styles.entryLabel}>
        <span className={styles.label}>{t.bpmLabel}</span>
        <input
          className={styles.input}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          aria-invalid={text !== '' && !valid}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </label>
      <Button type="submit" variant="primary" disabled={!valid || saving}>
        {t.bpmUse}
      </Button>
      <Button variant="secondary" onClick={onCancel}>
        {t.bpmCancel}
      </Button>
      {text !== '' && !valid && <p className={styles.invalid}>{t.bpmInvalid(MIN_BPM, MAX_BPM)}</p>}
    </form>
  );
}
