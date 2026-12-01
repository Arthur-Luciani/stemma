import { useState } from 'react';

import { formatEta } from '../../lib/format';
import { displayName } from '../../lib/session';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { ProgressBar } from '../../ui/ProgressBar';
import { Spinner } from '../../ui/Spinner';
import { SessionCover } from '../session/SessionCover';
import { useProcessingJobs } from './hooks';
import styles from './ProcessingDock.module.css';
import { QueueList } from './QueuePanel';
import { summarize, type ProcessingSummary } from './summary';

const STORAGE_KEY = 'stemma.dockExpanded';

function readExpanded(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeExpanded(value: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
  } catch {
    // Sem storage: só não lembra a preferência.
  }
}

export function SummaryIcon({ summary }: { summary: ProcessingSummary }) {
  if (summary.active) return <Spinner size={18} />;
  if (summary.job.state === 'failed') return <Icon name="error" size={20} className={styles.bad} />;
  return <Icon name="check_circle" size={20} className={styles.good} />;
}

/** 1ª linha do dock recolhido: "Separando 62% · falta ~1 min", "Na fila", "Falhou"… */
function headline(summary: ProcessingSummary): string {
  if (summary.job.state !== 'running') return summary.stage;
  const eta = formatEta(summary.job.eta_s);
  const pct = `${summary.stage} ${String(Math.round(summary.progress))}%`;
  return eta ? `${pct} · ${strings.session.skeleton.remaining(eta)}` : pct;
}

/**
 * Dock do PC no canto inferior direito (#114, painel). Recolhido, a capa em LED do job da vez
 * (acendendo na separação), o estado e o título; a seta abre a fila no mesmo canto. Some quando
 * não há jobs.
 */
export function ProcessingDock() {
  const jobs = useProcessingJobs();
  const [expanded, setExpanded] = useState(readExpanded);
  const summary = summarize(jobs);
  if (!summary) return null;

  const toggle = () => {
    setExpanded((value) => {
      writeExpanded(!value);
      return !value;
    });
  };

  if (expanded) {
    const active = jobs.filter((j) => j.state === 'running' || j.state === 'queued').length;
    return (
      <section className={styles.dockExpanded} aria-label={strings.processing.title}>
        <div className={styles.header}>
          <h2 className={styles.title}>
            {active > 0 ? strings.processing.queueTitle(active) : strings.processing.queueEmpty}
          </h2>
          <Button
            variant="secondary"
            size="sm"
            icon="expand_more"
            iconOnly
            label={strings.processing.collapse}
            className={styles.toggle}
            aria-expanded="true"
            onClick={toggle}
          />
        </div>
        <QueueList
          jobs={jobs}
          onShowActive={() => {
            writeExpanded(false);
            setExpanded(false);
          }}
        />
      </section>
    );
  }

  const sub = [
    displayName(summary.job.session),
    summary.more > 0 ? strings.processing.nInQueue(summary.more) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className={styles.dock} aria-label={strings.processing.title}>
      <div className={styles.collapsed}>
        <SessionCover session={summary.job.session} size={36} />
        <div className={styles.text}>
          <div className={styles.name}>{headline(summary)}</div>
          <div className={styles.meta}>{sub}</div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon="expand_less"
          iconOnly
          label={strings.processing.expand}
          className={styles.toggle}
          aria-expanded="false"
          onClick={toggle}
        />
      </div>
      {summary.active && (
        <ProgressBar
          value={summary.progress}
          thin
          label={strings.processing.title}
          className={styles.bar}
        />
      )}
    </section>
  );
}
