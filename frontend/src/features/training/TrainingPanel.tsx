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
import { SpeedBar } from './SpeedBar';
import styles from './TrainingPanel.module.css';
import { useSpeedPct, useTempo, type Tempo } from './useTraining';

const t = strings.training;

interface TrainingPanelProps {
  session: Session;
  engine: AudioEngine | null;
  /** O painel está aberto: só então a música sem BPM medido é medida. */
  open: boolean;
  /** PC: a dica fala em clique e na tecla 0. */
  desktop: boolean;
}

/**
 * O conteúdo do painel Treino (#212): o ritmo da música e a barra de velocidade. É o mesmo no
 * celular (gaveta) e no PC (janelinha). Os ganchos das próximas entregas (subir aos poucos,
 * clique) entram abaixo da velocidade.
 */
export function TrainingPanel({ session, engine, open, desktop }: TrainingPanelProps) {
  const tempo = useTempo(session, open);
  const pct = useSpeedPct(engine);
  const bpm = tempo.bpm;
  const setPct = (next: number) => {
    engine?.setSpeed(next / 100);
  };

  // A tecla 0 volta ao original também com o foco dentro da janelinha (os atalhos do mixer
  // ignoram teclas dentro de um diálogo).
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code !== 'Digit0' && event.code !== 'Numpad0') return;
    if (isTypingTarget(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    setPct(ORIGINAL_SPEED_PCT);
  };

  return (
    <div className={styles.panel} onKeyDown={onKeyDown}>
      <Rhythm tempo={tempo} />
      <div className={styles.section}>
        <SpeedBar pct={pct} bpm={bpm} onChange={setPct} touch={!desktop} />
      </div>
      <ClickSection engine={engine} tempo={tempo} />
    </div>
  );
}

function Rhythm({ tempo }: { tempo: Tempo }) {
  const { bpm, status, measuring } = tempo;
  const [editing, setEditing] = useState(false);
  const unknown = status === 'none' || (status === null && !measuring);
  const value = measuring
    ? t.measuring
    : bpm === null
      ? t.cannotMeasure
      : t.bpmValue(referenceBpm(bpm), status === 'medium');
  const note = status === 'medium' ? t.noteMedium : unknown ? t.noteNone : null;

  return (
    <div className={styles.section}>
      <div className={styles.rhythmRow}>
        <span className={styles.rhythmValue}>
          <span className={styles.label}>{t.rhythm}</span>
          <span className={cx(styles.bpm, bpm === null && styles.bpmNone)}>{value}</span>
        </span>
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
      </div>
      {note && <p className={styles.note}>{note}</p>}
      {!measuring && status !== null && !editing && (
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
      {editing && (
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
      )}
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
      {text !== '' && !valid && <p className={styles.invalid}>{t.bpmInvalid(MIN_BPM, MAX_BPM)}</p>}
    </form>
  );
}
