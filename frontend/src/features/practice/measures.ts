import type { Mede } from '../../practice/ports/mede';
import { strings } from '../../strings';

/** "mede tempo, força e pad", lido da declaração `mede` da porta (ADR 0039). */
export function measuresSummary(mede: Mede): string {
  const m = strings.practice.measures;
  const parts: string[] = [m.tempo, mede.acento === 'medido' ? m.force : m.forceEstimated];
  if (mede.ondeBateu) parts.push(m.pad);
  return m.summary(parts);
}
