import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './JumpGrid.module.css';
import { useCurrentSection, type JumpSection } from './sections';
import { formatShortClock } from './views';

interface JumpGridProps {
  sections: readonly JumpSection[];
  engine: AudioEngine | null;
  /** Pula para o começo do trecho. Não liga o loop. */
  onJump: (seconds: number) => void;
  className?: string;
}

/**
 * "Ir para" do mixer simples (A): os trechos em grade 2×2. Tocar pula para o começo, sem
 * loop; o trecho atual fica destacado. Sem trechos, o lugar tracejado ensina onde eles vão.
 */
export function JumpGrid({ sections, engine, onJump, className }: JumpGridProps) {
  const current = useCurrentSection(engine, sections);

  if (sections.length === 0) {
    return (
      <div className={cx(styles.empty, className)}>
        <p className={styles.emptyText}>{strings.mixer.simple.jumpEmpty}</p>
      </div>
    );
  }

  return (
    <div className={cx(styles.grid, className)}>
      {sections.map((section, index) => {
        const here = index === current;
        const time = formatShortClock(section.a);
        return (
          <button
            key={section.id}
            type="button"
            aria-label={strings.mixer.simple.jumpLabel(section.name, time)}
            aria-current={here ? 'true' : undefined}
            className={cx(styles.jump, here && styles.here)}
            onClick={() => {
              onJump(section.a);
            }}
          >
            <span className={styles.num} aria-hidden="true">
              {index + 1}
            </span>
            <span className={styles.text} aria-hidden="true">
              <span className={styles.name}>{section.name}</span>
              <span className={styles.time}>
                {here ? `${time} · ${strings.mixer.simple.now}` : time}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
