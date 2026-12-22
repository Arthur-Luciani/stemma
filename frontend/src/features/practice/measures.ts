import type { Measures } from '../../practice/ports/measures';
import { strings } from '../../strings';

/** "mede tempo, força e pad", lido da declaração `measures` da porta (ADR 0039). */
export function measuresSummary(measures: Measures): string {
  const m = strings.practice.measures;
  const parts: string[] = [m.time, measures.accent === 'measured' ? m.force : m.forceEstimated];
  if (measures.whereHit) parts.push(m.pad);
  return m.summary(parts);
}
