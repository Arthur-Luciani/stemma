import type { Section } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { cx } from '../../ui/cx';
import styles from './JumpGrid.module.css';
import { formatSectionRange, useSectionsHere, type TapAction } from './sections';
import { formatShortClock } from './views';

/** Teclas da grade 2×2. Com mais trechos, as 3 primeiras + "Todos · N". */
const GRID_KEYS = 4;
/** `?ir=todos`: a lista inteira dos trechos (back do Android fecha). */
const ALL_PARAM = 'ir';

interface JumpGridProps {
  sections: readonly Section[];
  engine: AudioEngine | null;
  /** O trecho em loop (ADR 0027): a tecla dele fica em tinta. */
  loopId: string | null;
  /** Tocou fora do loop na onda: a tecla em loop (a saída) dá um tranco. */
  nudging?: boolean;
  /** O ciclo de três toques (#160): vai para o começo, liga o loop, desliga. Devolve o que fez. */
  onPick: (id: string) => TapAction | null;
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
  /** O cursor está neste trecho (sem ser o do loop): o próximo toque liga o loop. */
  here: boolean;
  /** Este é o trecho em loop. */
  looping: boolean;
  nudging: boolean;
}

/** Rótulo (o que o toque faz), classe e tempo de um trecho do "Ir para". */
function keyParts(section: Section, { here, looping, nudging }: KeyState) {
  const time = formatShortClock(section.start_s);
  return {
    label: looping
      ? strings.mixer.simple.jumpLoopOff(section.name, time)
      : here
        ? strings.mixer.simple.jumpLoopOn(section.name, time)
        : strings.mixer.simple.jumpLabel(section.name, time),
    pressed: looping,
    className: cx(here && styles.here, looping && styles.on, looping && nudging && styles.nudge),
    time: looping
      ? `${formatSectionRange(section)} · ${strings.sections.rowLoop}`
      : here
        ? `${time} · ${strings.mixer.simple.now}`
        : time,
  };
}

/**
 * "Ir para" do mixer simples (A): os trechos em grade 2×2, pela ordem do tempo. Tocar segue o
 * ciclo de três toques (#160, ADR 0028): vai para o começo, liga o loop, desliga. Todo trecho sob
 * o cursor fica destacado (vários, se se sobrepõem); o em loop, em tinta. Com mais de 4, a 4ª
 * tecla abre a lista inteira. Sem trechos, o lugar tracejado ensina onde eles vão.
 */
export function JumpGrid({
  sections,
  engine,
  loopId,
  nudging = false,
  onPick,
  className,
}: JumpGridProps) {
  const current = useSectionsHere(engine, sections);
  const [, openAll] = useUrlParam(ALL_PARAM);

  if (sections.length === 0) return <JumpPlaceholder className={className} />;

  const overflow = sections.length > GRID_KEYS;
  const shown = overflow ? sections.slice(0, GRID_KEYS - 1) : sections;
  // O trecho em loop escondido no "Todos": a tecla dele faz as vezes (em tinta, com o tranco).
  const hiddenLoop = overflow && loopId !== null && !shown.some((s) => s.id === loopId);

  return (
    <>
      <div className={cx(styles.grid, className)}>
        {shown.map((section, index) => {
          const looping = section.id === loopId;
          const parts = keyParts(section, {
            index,
            here: !looping && current.includes(index),
            looping,
            nudging,
          });
          return (
            <button
              key={section.id}
              type="button"
              aria-label={parts.label}
              aria-pressed={parts.pressed}
              aria-current={current.includes(index) && !looping ? 'true' : undefined}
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
              !hiddenLoop && current.some((i) => i >= GRID_KEYS - 1) && styles.here,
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
  current: readonly number[];
  loopId: string | null;
  onPick: (id: string) => TapAction | null;
}) {
  const [all, , closeAll] = useUrlParam(ALL_PARAM);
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
            here: !looping && current.includes(index),
            looping,
            nudging: false,
          });
          return (
            <button
              key={section.id}
              type="button"
              aria-label={parts.label}
              aria-pressed={parts.pressed}
              aria-current={current.includes(index) && !looping ? 'true' : undefined}
              className={cx(styles.jump, styles.sheetKey, parts.className)}
              onClick={() => {
                // Ir para o começo deixa a lista aberta, para o 2º toque ligar o loop ali mesmo.
                if (onPick(section.id) !== 'go') closeAll();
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
  const current = useSectionsHere(engine, sections);
  if (sections.length === 0) return <JumpPlaceholder className={cx(styles.listEmpty, className)} />;
  return (
    <>
      <ul className={cx(styles.list, className)} aria-label={strings.sections.jumpAllTitle}>
        {sections.map((section, index) => {
          const looping = section.id === loopId;
          const parts = keyParts(section, {
            index,
            here: !looping && current.includes(index),
            looping,
            nudging,
          });
          return (
            <li key={section.id}>
              <button
                type="button"
                aria-label={parts.label}
                aria-pressed={parts.pressed}
                aria-current={current.includes(index) && !looping ? 'true' : undefined}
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
