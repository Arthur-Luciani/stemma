import type { Section } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { cx } from '../../ui/cx';
import styles from './JumpGrid.module.css';
import { formatSectionRange, useCurrentSection } from './sections';
import { formatShortClock } from './views';

/** Teclas da grade 2×2. Com mais trechos, as 3 primeiras + "Todos · N". */
const GRID_KEYS = 4;
/** `?ir=todos`: a lista inteira dos trechos (back do Android fecha). */
const ALL_PARAM = 'ir';

interface JumpGridProps {
  sections: readonly Section[];
  engine: AudioEngine | null;
  /** O trecho em loop (ADR 0027): a tecla dele fica em tinta, e as outras levam o loop. */
  loopId: string | null;
  /** Tocou fora do loop na onda: a tecla em loop (a saída) dá um tranco. */
  nudging?: boolean;
  /** Sem loop, pula para o começo; com loop, leva o loop; no que está em loop, desliga. */
  onPick: (id: string) => void;
  className?: string;
}

/** O lugar tracejado do "Ir para": sem trechos. */
export function JumpPlaceholder({ className }: { className?: string }) {
  return (
    <div className={cx(styles.empty, className)}>
      <p className={styles.emptyText}>{strings.mixer.simple.jumpEmpty}</p>
    </div>
  );
}

interface KeyState {
  index: number;
  /** O trecho sob o cursor (sem ser o do loop). */
  here: boolean;
  /** Este é o trecho em loop. */
  looping: boolean;
  /** Há um trecho em loop (este ou outro). */
  loopOn: boolean;
  nudging: boolean;
}

/** Rótulo, classe e tempo de um trecho do "Ir para", com ou sem loop. */
function keyParts(section: Section, { here, looping, loopOn, nudging }: KeyState) {
  const time = formatShortClock(section.start_s);
  return {
    label: looping
      ? strings.mixer.simple.jumpLoopOff(section.name, time)
      : loopOn
        ? strings.mixer.simple.jumpLoopTo(section.name, time)
        : strings.mixer.simple.jumpLabel(section.name, time),
    pressed: loopOn ? looping : undefined,
    className: cx(here && styles.here, looping && styles.on, looping && nudging && styles.nudge),
    time: looping
      ? `${formatSectionRange(section)} · ${strings.sections.rowLoop}`
      : here
        ? `${time} · ${strings.mixer.simple.now}`
        : time,
  };
}

/**
 * "Ir para" do mixer simples (A): os trechos em grade 2×2, pela ordem do tempo. Sem loop, tocar
 * pula para o começo; com loop, o loop vai junto (e tocar no que está em loop desliga, ADR 0027).
 * O trecho atual fica destacado; o em loop, em tinta. Com mais de 4, a 4ª tecla abre a lista
 * inteira. Sem trechos, o lugar tracejado ensina onde eles vão.
 */
export function JumpGrid({
  sections,
  engine,
  loopId,
  nudging = false,
  onPick,
  className,
}: JumpGridProps) {
  const current = useCurrentSection(engine, sections);
  const [, openAll] = useUrlParam(ALL_PARAM);

  if (sections.length === 0) return <JumpPlaceholder className={className} />;

  const overflow = sections.length > GRID_KEYS;
  const shown = overflow ? sections.slice(0, GRID_KEYS - 1) : sections;
  const loopOn = loopId !== null;
  // O trecho em loop escondido no "Todos": a tecla dele faz as vezes (em tinta, com o tranco).
  const hiddenLoop = overflow && loopOn && !shown.some((s) => s.id === loopId);

  return (
    <>
      <div className={cx(styles.grid, className)}>
        {shown.map((section, index) => {
          const looping = section.id === loopId;
          const parts = keyParts(section, {
            index,
            here: !looping && index === current,
            looping,
            loopOn,
            nudging,
          });
          return (
            <button
              key={section.id}
              type="button"
              aria-label={parts.label}
              aria-pressed={parts.pressed}
              aria-current={index === current && !looping ? 'true' : undefined}
              className={cx(styles.jump, parts.className)}
              onClick={() => {
                onPick(section.id);
              }}
            >
              <span className={styles.num} aria-hidden="true">
                {index + 1}
              </span>
              <span className={styles.text} aria-hidden="true">
                <span className={styles.name}>{section.name}</span>
                <span className={styles.time}>{parts.time}</span>
              </span>
            </button>
          );
        })}
        {overflow && (
          <button
            type="button"
            className={cx(
              styles.jump,
              styles.all,
              !hiddenLoop && current >= GRID_KEYS - 1 && styles.here,
              hiddenLoop && styles.on,
              hiddenLoop && nudging && styles.nudge,
            )}
            aria-label={strings.sections.jumpAllLabel(sections.length)}
            onClick={() => {
              openAll('todos');
            }}
          >
            <span className={styles.allText}>{strings.sections.jumpAll(sections.length)}</span>
          </button>
        )}
      </div>
      <JumpAllSheet sections={sections} current={current} loopId={loopId} onPick={onPick} />
    </>
  );
}

/**
 * `?ir=todos`: a lista inteira em gaveta (em pé, com mais de 4 trechos). Fica montada nas duas
 * orientações: girar com ela aberta a mantém aberta (deitado, como painel lateral).
 */
function JumpAllSheet({
  sections,
  current,
  loopId,
  onPick,
}: {
  sections: readonly Section[];
  current: number;
  loopId: string | null;
  onPick: (id: string) => void;
}) {
  const [all, , closeAll] = useUrlParam(ALL_PARAM);
  const loopOn = loopId !== null;
  return (
    <BottomSheet
      open={all !== null && sections.length > 0}
      onClose={closeAll}
      label={strings.sections.jumpAllTitle}
    >
      <h2 className={styles.sheetTitle}>{strings.sections.jumpAllTitle}</h2>
      <div className={styles.sheetList}>
        {sections.map((section, index) => {
          const looping = section.id === loopId;
          const parts = keyParts(section, {
            index,
            here: !looping && index === current,
            looping,
            loopOn,
            nudging: false,
          });
          return (
            <button
              key={section.id}
              type="button"
              aria-label={parts.label}
              aria-pressed={parts.pressed}
              aria-current={index === current && !looping ? 'true' : undefined}
              className={cx(styles.jump, styles.sheetKey, parts.className)}
              onClick={() => {
                onPick(section.id);
                closeAll();
              }}
            >
              <span className={styles.num} aria-hidden="true">
                {index + 1}
              </span>
              <span className={styles.text} aria-hidden="true">
                <span className={styles.name}>{section.name}</span>
                <span className={styles.time}>{parts.time}</span>
              </span>
            </button>
          );
        })}
      </div>
    </BottomSheet>
  );
}

/**
 * "Ir para" deitado (#84): todos os trechos numa lista com rolagem (linhas de 44px), o atual em
 * papel com o número em laranja, o em loop em tinta. Tocar faz o mesmo que na grade.
 */
export function JumpList({
  sections,
  engine,
  loopId,
  nudging = false,
  onPick,
  className,
}: JumpGridProps) {
  const current = useCurrentSection(engine, sections);
  if (sections.length === 0) return <JumpPlaceholder className={cx(styles.listEmpty, className)} />;
  const loopOn = loopId !== null;
  return (
    <>
      <ul className={cx(styles.list, className)} aria-label={strings.sections.jumpAllTitle}>
        {sections.map((section, index) => {
          const looping = section.id === loopId;
          const parts = keyParts(section, {
            index,
            here: !looping && index === current,
            looping,
            loopOn,
            nudging,
          });
          return (
            <li key={section.id}>
              <button
                type="button"
                aria-label={parts.label}
                aria-pressed={parts.pressed}
                aria-current={index === current && !looping ? 'true' : undefined}
                className={cx(styles.row, parts.className)}
                onClick={() => {
                  onPick(section.id);
                }}
              >
                <span className={cx(styles.num, styles.rowNum)} aria-hidden="true">
                  {index + 1}
                </span>
                <span className={styles.rowName} aria-hidden="true">
                  {section.name}
                </span>
                <span className={styles.time} aria-hidden="true">
                  {looping ? parts.time : formatShortClock(section.start_s)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <JumpAllSheet sections={sections} current={current} loopId={loopId} onPick={onPick} />
    </>
  );
}
