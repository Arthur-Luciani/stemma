import { useState, type FormEvent } from 'react';

import type { Section } from '../../api/types';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Dialog } from '../../ui/Dialog';
import { TextField } from '../../ui/TextField';
import styles from './SectionParts.module.css';
import {
  EDGE_LABEL,
  formatSectionRange,
  formatSectionTime,
  MAX_SECTION_NAME,
  NUDGE_S,
  type Edge,
} from './sections';

interface SectionListProps {
  sections: readonly Section[];
  activeId: string | null;
  onToggle: (id: string) => void;
  /** `pc`: a coluna do mixer do PC (linhas mais baixas, "Tocar em loop"). */
  variant?: 'phone' | 'pc';
  className?: string;
}

/** Lista dos trechos: tocar num trecho liga o loop dele; no ativo, desliga. */
export function SectionList({
  sections,
  activeId,
  onToggle,
  variant = 'phone',
  className,
}: SectionListProps) {
  return (
    <ul className={cx(styles.list, styles[variant], className)} aria-label={strings.sections.list}>
      {sections.map((section, index) => {
        const on = section.id === activeId;
        const range = formatSectionRange(section);
        return (
          <li key={section.id}>
            <button
              type="button"
              className={cx(styles.row, on && styles.on)}
              aria-pressed={on}
              aria-label={strings.sections.rowLabel(section.name, range, on)}
              onClick={() => {
                onToggle(section.id);
              }}
            >
              <span className={styles.num} aria-hidden="true">
                {index + 1}
              </span>
              <span className={styles.text} aria-hidden="true">
                <span className={styles.name}>{section.name}</span>
                <span className={styles.range}>
                  {on ? `${range} · ${strings.sections.looping}` : range}
                </span>
              </span>
              <span className={cx(styles.tag, on && styles.tagOn)} aria-hidden="true">
                {on
                  ? strings.sections.loopTag
                  : variant === 'pc'
                    ? strings.sections.playTagPc
                    : strings.sections.playTag}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface SectionEdgesProps {
  section: Section;
  onMark: (edge: Edge) => void;
  onNudge: (edge: Edge, delta: number) => void;
  className?: string;
}

/** A e B do trecho ativo: −0,1 · Marcar aqui (no cursor) · +0,1. */
export function SectionEdges({ section, onMark, onNudge, className }: SectionEdgesProps) {
  return (
    <div className={cx(styles.edges, className)}>
      {(['a', 'b'] as const).map((edge) => {
        const label = EDGE_LABEL[edge];
        const value = edge === 'a' ? section.start_s : section.end_s;
        return (
          <div key={edge} className={styles.edge}>
            <span className={styles.edgeValue}>
              <span className={styles.edgeKey}>{label}</span>
              <span className={styles.edgeTime}>{formatSectionTime(value)}</span>
            </span>
            <button
              type="button"
              className={styles.nudge}
              aria-label={strings.sections.minusLabel(label)}
              onClick={() => {
                onNudge(edge, -NUDGE_S);
              }}
            >
              {strings.sections.minus}
            </button>
            <button
              type="button"
              className={styles.here}
              aria-label={strings.sections.markLabel(label)}
              onClick={() => {
                onMark(edge);
              }}
            >
              {strings.sections.markHere}
            </button>
            <button
              type="button"
              className={styles.nudge}
              aria-label={strings.sections.plusLabel(label)}
              onClick={() => {
                onNudge(edge, NUDGE_S);
              }}
            >
              {strings.sections.plus}
            </button>
          </div>
        );
      })}
    </div>
  );
}

interface SectionMapProps {
  sections: readonly Section[];
  activeId: string | null;
  duration: number;
  /** Toque: posição (s) no mapa. */
  onJump: (seconds: number) => void;
  className?: string;
}

/**
 * Mapa da música: os trechos como faixas na largura toda (o ativo com retícula laranja) e o
 * cursor, pela CSS var `--progress` de um ancestral (escrita pelo `usePlayhead`). É um atalho
 * de toque e mouse; pelo teclado, a lista faz o mesmo (por isso fica fora do Tab).
 */
export function SectionMap({ sections, activeId, duration, onJump, className }: SectionMapProps) {
  const pct = (seconds: number) => `${String(duration > 0 ? (seconds / duration) * 100 : 0)}%`;
  return (
    <button
      type="button"
      className={cx(styles.map, className)}
      aria-label={strings.sections.map}
      tabIndex={-1}
      onClick={(event) => {
        // Enter/Espaço não têm posição (clientX 0): não pula para o início.
        if (event.detail === 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width <= 0 || !(duration > 0)) return;
        onJump(Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1) * duration);
      }}
    >
      {sections.map((section) => (
        <span
          key={section.id}
          className={cx(styles.segment, section.id === activeId && styles.segmentOn)}
          style={{ left: pct(section.start_s), width: pct(section.end_s - section.start_s) }}
        />
      ))}
      <span className={styles.mapHead} />
    </button>
  );
}

/** Distância mínima entre dois números da régua (fração da largura), para não se cobrirem. */
const RULER_GAP = 0.03;

/** Os números que cabem: um trecho colado no anterior fica sem número (o ativo sempre tem). */
function rulerMarks(sections: readonly Section[], activeId: string | null, duration: number) {
  const shown: { section: Section; index: number }[] = [];
  sections.forEach((section, index) => {
    const at = section.start_s / duration;
    const last = shown.at(-1);
    if (last && at - last.section.start_s / duration < RULER_GAP) {
      if (section.id !== activeId) return;
      if (last.section.id !== activeId) shown.pop();
    }
    shown.push({ section, index });
  });
  return shown;
}

interface SectionRulerProps {
  sections: readonly Section[];
  activeId: string | null;
  duration: number;
  className?: string;
}

/**
 * Régua dos Trechos deitados (#84): o número de cada trecho no começo dele, na largura da onda
 * (o ativo em laranja). Só leitura: tocar num trecho é pela lista, também pelo teclado.
 */
export function SectionRuler({ sections, activeId, duration, className }: SectionRulerProps) {
  if (!(duration > 0)) return <div className={cx(styles.ruler, className)} aria-hidden="true" />;
  return (
    <div className={cx(styles.ruler, className)} aria-hidden="true">
      {rulerMarks(sections, activeId, duration).map(({ section, index }) => (
        <span
          key={section.id}
          className={cx(styles.rulerMark, section.id === activeId && styles.rulerOn)}
          style={{ left: `${String((section.start_s / duration) * 100)}%` }}
        >
          {index + 1}
        </span>
      ))}
    </div>
  );
}

interface SectionDialogProps {
  section: Section;
  onClose: () => void;
  onRename: (name: string) => void;
  onRemove: () => void;
}

/** Renomear e excluir o trecho (lápis ao lado do nome). Excluir confirma na própria linha. */
export function SectionDialog({ section, onClose, onRename, onRemove }: SectionDialogProps) {
  const [name, setName] = useState(section.name);
  const [confirming, setConfirming] = useState(false);
  const clean = name.trim();
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!clean) return;
    if (clean !== section.name) onRename(clean);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={strings.sections.dialogTitle}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {strings.sections.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={!clean}
            onClick={() => {
              submit();
            }}
          >
            {strings.sections.save}
          </Button>
        </>
      }
    >
      <form onSubmit={submit}>
        <TextField
          label={strings.sections.nameLabel}
          value={name}
          maxLength={MAX_SECTION_NAME}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </form>
      {confirming ? (
        <div className={styles.confirm} role="group" aria-label={strings.sections.remove}>
          <span className={styles.confirmText}>{strings.sections.confirmRemove(section.name)}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setConfirming(false);
            }}
          >
            {strings.sections.keep}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              onRemove();
              onClose();
            }}
          >
            {strings.sections.confirm}
          </Button>
        </div>
      ) : (
        <Button
          variant="ghost"
          icon="delete"
          className={styles.remove}
          onClick={() => {
            setConfirming(true);
          }}
        >
          {strings.sections.remove}
        </Button>
      )}
    </Dialog>
  );
}
