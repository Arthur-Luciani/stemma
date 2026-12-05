import type { Session } from '../../api/types';
import { strings } from '../../strings';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { SkeletonList } from '../../ui/Skeleton';
import { FilterOption } from '../library/LibraryFilters';
import filterStyles from '../library/LibraryFilters.module.css';
import { useSetlists, useToggleSetlist } from './hooks';
import styles from './AddToSetlist.module.css';

/**
 * "Adicionar a repertório" do ⋯ da música (#77, painel): os repertórios com caixas de marcar.
 * Marcar põe a música no fim do repertório; desmarcar tira. Cada toque já salva.
 */
export function AddToSetlist({
  session,
  desktop,
  onClose,
  onNew,
}: {
  session: Session;
  desktop: boolean;
  onClose: () => void;
  onNew: () => void;
}) {
  const setlists = useSetlists({ sessionId: session.id });
  const toggle = useToggleSetlist();
  const items = setlists.data?.items ?? [];
  const title = strings.setlists.addToTitle(session.title);

  const list = setlists.isPending ? (
    <SkeletonList rows={3} thumb={false} label={strings.app.loading} />
  ) : (
    <div className={filterStyles.options}>
      {items.map((setlist) => {
        // Enquanto o toque nesta linha não volta, mostra o que foi pedido.
        const pending =
          toggle.isPending && toggle.variables.setlistId === setlist.id
            ? toggle.variables.inSetlist
            : undefined;
        const checked = pending ?? setlist.contains === true;
        return (
          <FilterOption
            key={setlist.id}
            label={setlist.name}
            count={setlist.count}
            selected={checked}
            onSelect={() => {
              toggle.mutate({ setlistId: setlist.id, sessionId: session.id, inSetlist: !checked });
            }}
          />
        );
      })}
      {items.length === 0 && <p className={filterStyles.none}>{strings.setlists.noSetlists}</p>}
    </div>
  );

  const newButton = (
    <Button variant="secondary" size="sm" icon="add" onClick={onNew}>
      {strings.library.newSetlist}
    </Button>
  );

  if (desktop) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={title}
        actions={
          <>
            {newButton}
            <Button variant="primary" onClick={onClose}>
              {strings.common.close}
            </Button>
          </>
        }
      >
        <div className={styles.scroll}>{list}</div>
      </Dialog>
    );
  }
  return (
    <BottomSheet open onClose={onClose} label={title}>
      <div className={styles.head}>
        <h2 className={styles.title}>{title}</h2>
        {newButton}
      </div>
      {list}
    </BottomSheet>
  );
}
