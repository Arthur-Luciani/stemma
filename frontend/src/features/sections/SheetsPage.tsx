import { strings } from '../../strings';
import { SheetEmblem } from '../../ui/Emblem';
import { SectionPlaceholder } from './SectionPlaceholder';

/** Partituras (ADR 0038): a seção existe antes do conteúdo; por enquanto, diz que vem depois. */
export function SheetsPage() {
  return (
    <SectionPlaceholder
      title={strings.sheets.title}
      emptyTitle={strings.sheets.emptyTitle}
      emptyBody={strings.sheets.emptyBody}
      emblem={<SheetEmblem size={48} />}
    />
  );
}
