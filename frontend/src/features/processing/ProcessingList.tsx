import type { Job } from '../../api/types';
import { JobCard } from './JobCard';
import { startEstimates } from './hooks';
import styles from './ProcessingList.module.css';

interface ProcessingListProps {
  jobs: readonly Job[];
  replaceOnNavigate?: boolean;
}

export function ProcessingList({ jobs, replaceOnNavigate }: ProcessingListProps) {
  const starts = startEstimates(jobs);
  return (
    <ul className={styles.list}>
      {jobs.map((job) => (
        <li key={job.id}>
          <JobCard job={job} replaceOnNavigate={replaceOnNavigate} startsInS={starts.get(job.id)} />
        </li>
      ))}
    </ul>
  );
}
