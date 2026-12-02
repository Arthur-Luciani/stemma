import { useEffect } from 'react';

import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { useJobs, useProcessingJobs } from './hooks';
import styles from './ProcessingButton.module.css';
import { ProcessingList } from './ProcessingList';
import { summarize, type ProcessingSummary } from './summary';

const RING_RADIUS = 17;

/** Anel em volta do ícone: o progresso da separação; cheio e colorido quando pronta ou falhou. */
function Ring({ summary }: { summary: ProcessingSummary }) {
  const { state } = summary.job;
  const filled = state === 'done' || state === 'failed';
  const value = state === 'running' ? summary.progress : filled ? 100 : 0;
  return (
    <svg className={styles.ring} viewBox="0 0 44 44" aria-hidden="true" focusable="false">
      <circle className={styles.track} cx="22" cy="22" r={RING_RADIUS} pathLength="100" />
      {value > 0 && (
        <circle
          className={cx(
            styles.arc,
            state === 'done' && styles.arcGood,
            state === 'failed' && styles.arcBad,
          )}
          cx="22"
          cy="22"
          r={RING_RADIUS}
          pathLength="100"
          strokeDasharray={`${String(Math.min(100, value))} 100`}
        />
      )}
    </svg>
  );
}

/**
 * Botão de processamento do celular (#124): no cabeçalho da Biblioteca, ao lado do ⓘ. Um ícone de
 * aviso com o anel de progresso do job da vez e o selo com a quantidade (laranja trabalhando,
 * vermelho falhou, verde pronta). Abre o sheet de processamento (`?jobs=1`). Sem jobs, some.
 */
export function ProcessingButton() {
  const jobs = useProcessingJobs();
  const [sheet, openSheet, closeSheet] = useUrlParam('jobs');
  const summary = summarize(jobs);
  const open = sheet === '1' && summary !== null;
  const loaded = useJobs().isSuccess;

  // Descartou o último job com o sheet aberto: fecha de verdade (tira o `?jobs=1`), senão o
  // sheet reabriria sozinho no próximo job e o back ficaria "sem efeito".
  const empty = loaded && summary === null;
  useEffect(() => {
    if (sheet === '1' && empty) closeSheet();
  }, [sheet, empty, closeSheet]);

  const state = summary?.job.state;
  const tone = state === 'failed' ? styles.bad : state === 'done' ? styles.good : styles.active;

  return (
    <>
      {summary && (
        <button
          type="button"
          className={styles.button}
          aria-label={strings.processing.openState(
            [summary.stage, summary.detail].filter(Boolean).join(' · '),
          )}
          aria-haspopup="dialog"
          onClick={() => {
            openSheet('1');
          }}
        >
          <Ring summary={summary} />
          <Icon name="notifications" size={22} />
          <span className={cx(styles.badge, tone)} aria-hidden="true">
            {jobs.length}
          </span>
        </button>
      )}
      <BottomSheet open={open} onClose={closeSheet} label={strings.processing.title} tall>
        <div className={styles.sheetHeader}>
          <h2 className={styles.sheetTitle}>{strings.processing.title}</h2>
          <span className={styles.gpu}>{strings.processing.gpu}</span>
        </div>
        <ProcessingList jobs={jobs} replaceOnNavigate />
      </BottomSheet>
    </>
  );
}
