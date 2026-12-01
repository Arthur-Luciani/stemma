import type { Section } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { cx } from '../../ui/cx';
import styles from './JumpGrid.module.css';
import { useCurrentSection } from './sections';
import { formatShortClock } from './views';

/** Teclas da grade 2×2. Com mais trechos, as 3 primeiras + "Todos · N". */
const GRID_KEYS = 4;
/** `?ir=todos`: a lista inteira dos trechos (back do Android fecha). */
const ALL_PARAM = 'ir';

interface JumpGridProps {
  sections: readonly Section[];
  engine: AudioEngine | null;
  /** Pula para o começo do trecho. Não liga o loop. */
  onJump: (seconds: number) => void;
  className?: string;
}

/** O lugar tracejado do "Ir para": sem trechos, e no esqueleto da música processando (#92). */
export function JumpPlaceholder({ className }: { className?: string }) {
  return (
    <div className={cx(styles.empty, className)}>
      <p className={styles.emptyText}>{strings.mixer.simple.jumpEmpty}</p>
    </div>
  );
}

/**
 * "Ir para" do mixer simples (A): os trechos em grade 2×2, pela ordem do tempo. Tocar pula
 * para o começo, sem loop; o trecho atual fica destacado. Com mais de 4, a 4ª tecla abre a
 * lista inteira. Sem trechos, o lugar tracejado ensina onde eles vão.
 */
export function JumpGrid({ sections, engine, onJump, className }: JumpGridProps) {
  const current = useCurrentSection(engine, sections);
  const [, openAll] = useUrlParam(ALL_PARAM);

  if (sections.length === 0) return <JumpPlaceholder className={className} />;

  const overflow = sections.length > GRID_KEYS;
  const shown = overflow ? sections.slice(0, GRID_KEYS - 1) : sections;
  const key = (section: Section, index: number, onPick: () => void) =>
    jumpKey(section, index, index === current, onPick);

  return (
    <>
      <div className={cx(styles.grid, className)}>
        {shown.map((section, index) =>
          key(section, index, () => {
            onJump(section.start_s);
          }),
        )}
        {overflow && (
          <button
            type="button"
            className={cx(styles.jump, styles.all, current >= GRID_KEYS - 1 && styles.here)}
            aria-label={strings.sections.jumpAllLabel(sections.length)}
            onClick={() => {
              openAll('todos');
            }}
          >
            <span className={styles.allText}>{strings.sections.jumpAll(sections.length)}</span>
          </button>
        )}
      </div>
      <JumpAllSheet sections={sections} current={current} onJump={onJump} />
    </>
  );
}

/** Uma tecla do "Ir para": número, nome e início (o atual com "· agora"). */
function jumpKey(
  section: Section,
  index: number,
  here: boolean,
  onPick: () => void,
  extra?: string,
) {
  const time = formatShortClock(section.start_s);
  return (
    <button
      key={section.id}
      type="button"
      aria-label={strings.mixer.simple.jumpLabel(section.name, time)}
      aria-current={here ? 'true' : undefined}
      className={cx(styles.jump, here && styles.here, extra)}
      onClick={onPick}
    >
      <span className={styles.num} aria-hidden="true">
        {index + 1}
      </span>
      <span className={styles.text} aria-hidden="true">
        <span className={styles.name}>{section.name}</span>
        <span className={styles.time}>{here ? `${time} · ${strings.mixer.simple.now}` : time}</span>
      </span>
    </button>
  );
}

/**
 * `?ir=todos`: a lista inteira em gaveta (em pé, com mais de 4 trechos). Fica montada nas duas
 * orientações: girar com ela aberta a mantém aberta (deitado, como painel lateral).
 */
function JumpAllSheet({
  sections,
  current,
  onJump,
}: {
  sections: readonly Section[];
  current: number;
  onJump: (seconds: number) => void;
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
        {sections.map((section, index) =>
          jumpKey(
            section,
            index,
            index === current,
            () => {
              onJump(section.start_s);
              closeAll();
            },
            styles.sheetKey,
          ),
        )}
      </div>
    </BottomSheet>
  );
}

/**
 * "Ir para" deitado (#84): todos os trechos numa lista com rolagem (linhas de 44px), o atual em
 * papel com o número em laranja. Tocar pula para o começo, sem loop.
 */
export function JumpList({ sections, engine, onJump, className }: JumpGridProps) {
  const current = useCurrentSection(engine, sections);
  if (sections.length === 0) return <JumpPlaceholder className={cx(styles.listEmpty, className)} />;
  return (
    <>
      <ul className={cx(styles.list, className)} aria-label={strings.sections.jumpAllTitle}>
        {sections.map((section, index) => {
          const here = index === current;
          const time = formatShortClock(section.start_s);
          return (
            <li key={section.id}>
              <button
                type="button"
                aria-label={strings.mixer.simple.jumpLabel(section.name, time)}
                aria-current={here ? 'true' : undefined}
                className={cx(styles.row, here && styles.here)}
                onClick={() => {
                  onJump(section.start_s);
                }}
              >
                <span className={cx(styles.num, styles.rowNum)} aria-hidden="true">
                  {index + 1}
                </span>
                <span className={styles.rowName} aria-hidden="true">
                  {section.name}
                </span>
                <span className={styles.time} aria-hidden="true">
                  {time}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <JumpAllSheet sections={sections} current={current} onJump={onJump} />
    </>
  );
}
