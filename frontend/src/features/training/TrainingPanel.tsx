import { useEffect, useState, type KeyboardEvent } from 'react';

import type { Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import {
  defaultRamp,
  RAMP_EDGE_STEP,
  rampBounds,
  rampLaps,
  rampStartPct,
  rampStepBounds,
  type Ramp,
} from '../../audio/ramp';
import { ORIGINAL_SPEED_PCT, referenceBpm } from '../../audio/speed';
import { MAX_BPM, MIN_BPM } from '../../lib/tempo';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { Collapse } from '../../ui/Collapse';
import { Switch } from '../../ui/Switch';
import { cx } from '../../ui/cx';
import { isTypingTarget } from '../mixer/shortcuts';
import { ClickSection } from './ClickSection';
import { SpeedBar } from './SpeedBar';
import styles from './TrainingPanel.module.css';
import { useLoopOn, useRamp, useSpeedPct, useTempo, type Tempo } from './useTraining';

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
      {/* No PC, com largura de sobra, vira duas colunas (ritmo e velocidade | rampa e clique):
          a janelinha aberta não passa de ~430 px de altura e não chega ao rodapé de atalhos. */}
      <div className={styles.column}>
        <Rhythm tempo={tempo} />
        <div className={styles.section}>
          <SpeedBar pct={pct} bpm={bpm} onChange={setPct} touch={!desktop} />
        </div>
      </div>
      <div className={styles.column}>
        <RampSection engine={engine} bpm={bpm} desktop={desktop} />
        <ClickSection engine={engine} tempo={tempo} desktop={desktop} />
      </div>
    </div>
  );
}

/**
 * "Subir aos poucos" (#213): só com um trecho em loop. Ligar põe a velocidade no começo; a
 * cada volta o engine sobe um passo até o alvo. A configuração enquanto desligada fica aqui;
 * ligada, vale a do engine (que sobrevive ao painel fechado).
 */
function RampSection({
  engine,
  bpm,
  desktop,
}: {
  engine: AudioEngine | null;
  bpm: number | null;
  desktop: boolean;
}) {
  const loopOn = useLoopOn(engine);
  const active = useRamp(engine);
  const [draft, setDraft] = useState<Ramp>(() => defaultRamp(bpm));
  // O BPM pode chegar (ou ser corrigido) com o painel aberto: o rascunho passa a ser nele.
  const unit = bpm === null ? null : referenceBpm(bpm);
  const config = active ?? (draft.bpm === unit ? draft : defaultRamp(bpm));
  const inBpm = unit !== null;
  // Corrigir o BPM com a rampa rodando muda a régua dela: desliga (a velocidade fica).
  useEffect(() => {
    if (active && active.bpm !== unit) engine?.setRamp(null);
  }, [active, unit, engine]);

  const edit = (patch: Partial<Ramp>, restart = false) => {
    const next = { ...config, ...patch };
    setDraft(next);
    if (!engine || !active) return;
    engine.setRamp(next);
    if (restart) engine.setSpeed(rampStartPct(next) / 100);
  };
  const toggle = (on: boolean) => {
    if (!engine) return;
    if (!on) {
      engine.setRamp(null);
      return;
    }
    // Sem loop não liga; ligada, a primeira volta já toca no começo.
    engine.setRamp(config);
    engine.setSpeed(rampStartPct(config) / 100);
  };

  const { min, max } = rampBounds(unit);
  const stepBounds = rampStepBounds(unit);
  const disabled = !loopOn || !engine;
  const sub = disabled
    ? desktop
      ? t.rampNeedsLoopPc
      : t.rampNeedsLoop
    : active
      ? t.rampOn(active.start, active.end, active.step, rampLaps(active), inBpm)
      : t.rampOff(inBpm);

  return (
    <div className={styles.section}>
      <div className={styles.option}>
        <span className={styles.optionText}>
          <span className={styles.optionTitle}>{t.ramp}</span>
          <span className={styles.optionSub}>{sub}</span>
        </span>
        <Switch label={t.ramp} checked={active !== null} disabled={disabled} onChange={toggle} />
      </div>
      <Collapse open={active !== null}>
        <div className={styles.steppers}>
          <Stepper
            label={t.rampStart}
            value={t.rampValue(config.start, inBpm)}
            what={t.rampStartWhat(inBpm)}
            canLess={config.start - RAMP_EDGE_STEP >= min}
            canMore={config.start + RAMP_EDGE_STEP <= config.end - config.step}
            onLess={() => {
              edit({ start: config.start - RAMP_EDGE_STEP }, true);
            }}
            onMore={() => {
              edit({ start: config.start + RAMP_EDGE_STEP }, true);
            }}
          />
          <Stepper
            label={t.rampStep}
            value={t.rampStepValue(config.step, inBpm)}
            what={t.rampStepWhat(inBpm)}
            canLess={config.step - stepBounds.unit >= stepBounds.min}
            canMore={config.step + stepBounds.unit <= stepBounds.max}
            onLess={() => {
              edit({ step: config.step - stepBounds.unit });
            }}
            onMore={() => {
              edit({ step: config.step + stepBounds.unit });
            }}
          />
          <Stepper
            label={t.rampEnd}
            value={t.rampValue(config.end, inBpm)}
            what={t.rampEndWhat(inBpm)}
            canLess={config.end - RAMP_EDGE_STEP >= config.start + config.step}
            canMore={config.end + RAMP_EDGE_STEP <= max}
            onLess={() => {
              edit({ end: config.end - RAMP_EDGE_STEP });
            }}
            onMore={() => {
              edit({ end: config.end + RAMP_EDGE_STEP });
            }}
          />
        </div>
      </Collapse>
    </div>
  );
}

function Stepper({
  label,
  value,
  what,
  canLess,
  canMore,
  onLess,
  onMore,
}: {
  label: string;
  value: string;
  what: string;
  canLess: boolean;
  canMore: boolean;
  onLess: () => void;
  onMore: () => void;
}) {
  return (
    <div className={styles.stepper}>
      <span className={styles.stepperLabel}>{label}</span>
      <span className={styles.stepperControl}>
        <button
          type="button"
          className={styles.stepBtn}
          aria-label={t.rampLess(what)}
          disabled={!canLess}
          onClick={onLess}
        >
          −
        </button>
        <span className={styles.stepperValue}>{value}</span>
        <button
          type="button"
          className={styles.stepBtn}
          aria-label={t.rampMore(what)}
          disabled={!canMore}
          onClick={onMore}
        >
          +
        </button>
      </span>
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
