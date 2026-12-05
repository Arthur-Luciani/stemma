import { useState } from 'react';

import type { Session } from '../../api/types';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import filterStyles from '../library/LibraryFilters.module.css';
import { PICKER_PAGE_SIZE, usePickerSessions } from './hooks';
import { matchesSearch } from './reorder';
import styles from './SongPicker.module.css';

type Tab = 'all' | 'in';

/**
 * "Adicionar músicas" do editor de repertório (#77, painel): busca, a chave Todas | Já no
 * repertório e caixas de marcar, 20 por vez com "Mostrar mais". "Todas" busca no servidor (5000
 * músicas); "Já no repertório" filtra a lista do editor, na ordem dele.
 */
export function SongPicker({
  chosen,
  onToggle,
  desktop,
  onDone,
}: {
  chosen: readonly Session[];
  onToggle: (session: Session) => void;
  desktop: boolean;
  /** Celular: o "Pronto · N músicas" que fecha a folha. */
  onDone?: () => void;
}) {
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [inLimit, setInLimit] = useState(PICKER_PAGE_SIZE);
  const search = usePickerSessions(q, tab === 'all');
  const chosenIds = new Set(chosen.map((s) => s.id));
  const query = q.trim();

  let shown: readonly Session[];
  let note: string;
  let more: number;
  let loadMore: () => void;
  if (tab === 'in') {
    const found = chosen.filter((s) => matchesSearch(`${s.title} ${s.artist}`, query));
    shown = found.slice(0, inLimit);
    note = strings.setlists.inNote;
    more = Math.min(PICKER_PAGE_SIZE, found.length - shown.length);
    loadMore = () => {
      setInLimit((n) => n + PICKER_PAGE_SIZE);
    };
  } else {
    const pages = search.data?.pages ?? [];
    shown = pages.flatMap((page) => page.items);
    const total = pages[0]?.total ?? 0;
    note = query
      ? strings.setlists.foundNote(total, shown.length)
      : strings.setlists.recentNote(shown.length, total);
    more = search.hasNextPage ? Math.min(PICKER_PAGE_SIZE, total - shown.length) : 0;
    loadMore = () => {
      if (!search.isFetchingNextPage) void search.fetchNextPage();
    };
  }
  const empty =
    shown.length === 0 && (tab === 'in' || (search.isSuccess && !search.isPlaceholderData));

  return (
    <div className={cx(styles.picker, desktop && styles.desktop)}>
      <label className={filterStyles.search}>
        <Icon name="search" size={18} />
        <input
          type="search"
          className={filterStyles.searchInput}
          aria-label={strings.setlists.searchSongs}
          placeholder={strings.setlists.searchSongs}
          value={q}
          onChange={(event) => {
            setQ(event.target.value);
            setInLimit(PICKER_PAGE_SIZE);
          }}
        />
      </label>
      <div className={styles.tabs} role="group" aria-label={strings.setlists.addSongs}>
        <button
          type="button"
          className={cx(styles.tab, tab === 'all' && styles.tabOn)}
          aria-pressed={tab === 'all'}
          onClick={() => {
            setTab('all');
          }}
        >
          {strings.setlists.showAll}
        </button>
        <button
          type="button"
          className={cx(styles.tab, tab === 'in' && styles.tabOn)}
          aria-pressed={tab === 'in'}
          onClick={() => {
            setTab('in');
            setInLimit(PICKER_PAGE_SIZE);
          }}
        >
          {strings.setlists.showIn(chosen.length)}
        </button>
      </div>
      <span className={styles.note} aria-live="polite">
        {note}
      </span>
      <div className={styles.list}>
        {empty && query && <p className={filterStyles.none}>{strings.setlists.noMatch(query)}</p>}
        {shown.map((session) => {
          const on = chosenIds.has(session.id);
          return (
            <button
              key={session.id}
              type="button"
              className={styles.song}
              aria-pressed={on}
              onClick={() => {
                onToggle(session);
              }}
            >
              <span
                className={cx(filterStyles.check, on && filterStyles.checkOn)}
                aria-hidden="true"
              />
              <span className={styles.text}>
                <span className={styles.title}>{session.title}</span>
                <span className={styles.artist}>{session.artist}</span>
              </span>
            </button>
          );
        })}
        {more > 0 && (
          <Button variant="ghost" size="sm" className={styles.more} onClick={loadMore}>
            {strings.setlists.showMore(more)}
          </Button>
        )}
      </div>
      {onDone && (
        <Button variant="primary" block onClick={onDone}>
          {strings.setlists.done(chosen.length)}
        </Button>
      )}
    </div>
  );
}
