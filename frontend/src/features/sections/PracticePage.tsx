import { strings } from '../../strings';
import { MetronomeEmblem } from '../../ui/Emblem';
import { SectionPlaceholder } from './SectionPlaceholder';

/** Prática (ADR 0038): vazia até a lista de rudimentos (#292). */
export function PracticePage() {
  return (
    <SectionPlaceholder
      title={strings.practice.title}
      emptyTitle={strings.practice.emptyTitle}
      emptyBody={strings.practice.emptyBody}
      emblem={<MetronomeEmblem size={48} />}
    />
  );
}
