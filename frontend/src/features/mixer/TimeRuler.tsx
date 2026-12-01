import type { Section } from '../../api/types';
import { formatDuration } from '../../lib/format';
import { cx } from '../../ui/cx';
import { rulerTicks } from './timeline';
import styles from './TimeRuler.module.css';

/**
 * Régua de tempo acima das lanes (desktop). Com `sections` (#116, painel), a marca numerada de
 * cada trecho no começo dele, na ordem do tempo; o ativo em laranja. Só leitura: tocar num trecho
 * é pela coluna Trechos (também pelo teclado).
 */
export function TimeRuler({
  duration,
  sections = [],
  activeId = null,
  className,
}: {
  duration: number;
  sections?: readonly Section[];
  activeId?: string | null;
  className?: string;
}) {
  return (
    <div
      className={cx(styles.ruler, sections.length > 0 && styles.withSections, className)}
      aria-hidden="true"
    >
      {rulerTicks(duration).map((t) => (
        <span key={t} className={styles.tick} style={{ left: `${String((t / duration) * 100)}%` }}>
          {formatDuration(t)}
        </span>
      ))}
      {duration > 0 &&
        sections.map((section, index) => (
          <span
            key={section.id}
            className={cx(styles.section, section.id === activeId && styles.active)}
            // Um trecho no fim da música não deixa a marca passar da régua.
            style={{ left: `min(${String((section.start_s / duration) * 100)}%, 100% - 18px)` }}
          >
            {index + 1}
          </span>
        ))}
    </div>
  );
}
