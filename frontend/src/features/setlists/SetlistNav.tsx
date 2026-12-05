import { useState } from 'react';
import { Link } from 'react-router';

import type { Setlist } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { FilterOption } from '../library/LibraryFilters';
import filterStyles from '../library/LibraryFilters.module.css';
import { matchesSearch } from './reorder';
import styles from './SetlistNav.module.css';

function SearchSetlists({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  return (
    <label className={filterStyles.search}>
      <Icon name="search" size={18} />
      <input
        type="search"
        className={filterStyles.searchInput}
        aria-label={strings.library.searchSetlist}
        placeholder={strings.library.searchSetlist}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}

/**
 * Gaveta Repertório do celular (#77, painel): busca, "Todas as músicas · N", os repertórios com
 * a contagem e o lápis de cada um. "Novo repertório" fica no título da gaveta.
 */
export function SetlistOptions({
  items,
  libraryTotal,
  selected,
  onPick,
  onEdit,
}: {
  items: readonly Setlist[];
  libraryTotal?: number;
  selected: string;
  onPick: (id: string | null) => void;
  onEdit: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const shown = items.filter((s) => matchesSearch(s.name, q));
  return (
    <div className={filterStyles.artists}>
      <SearchSetlists value={q} onChange={setQ} />
      <div className={filterStyles.options}>
        {!q.trim() && (
          <FilterOption
            label={strings.library.allSongs}
            count={libraryTotal}
            selected={!selected}
            onSelect={() => {
              onPick(null);
            }}
          />
        )}
        {shown.map((setlist) => (
          <div key={setlist.id} className={styles.optionRow}>
            <FilterOption
              label={setlist.name}
              count={setlist.count}
              selected={setlist.id === selected}
              onSelect={() => {
                onPick(setlist.id);
              }}
            />
            <button
              type="button"
              className={styles.edit}
              aria-label={strings.library.editSetlistNamed(setlist.name)}
              onClick={() => {
                onEdit(setlist.id);
              }}
            >
              <Icon name="edit" size={20} />
            </button>
          </div>
        ))}
        {q.trim() && shown.length === 0 && (
          <p className={filterStyles.none}>{strings.library.noSetlist(q.trim())}</p>
        )}
      </div>
    </div>
  );
}

/**
 * Barra lateral da Biblioteca do PC (#77, painel): "Todas as músicas · N" e os Repertórios com
 * busca e "+ Novo". Cada repertório é um link (`?rep=`); o ativo fica em tinta cheia.
 */
export function SetlistSidebar({
  items,
  libraryTotal,
  selected,
  allActive,
  onNew,
}: {
  items: readonly Setlist[];
  libraryTotal?: number;
  selected: string;
  /** "Todas as músicas" é a página atual (sem repertório, busca nem filtro). */
  allActive: boolean;
  onNew: () => void;
}) {
  const [q, setQ] = useState('');
  const shown = items.filter((s) => matchesSearch(s.name, q));
  return (
    <>
      <Link
        to="/"
        className={cx(styles.link, styles.all, !selected && styles.active)}
        aria-current={allActive ? 'page' : undefined}
      >
        <span className={styles.linkName}>{strings.library.allSongs}</span>
        {libraryTotal !== undefined && <span className={styles.count}>{libraryTotal}</span>}
      </Link>
      <div className={styles.head}>
        <h2 className={styles.heading}>{strings.library.setlists}</h2>
        <button
          type="button"
          className={styles.new}
          aria-label={strings.library.newSetlist}
          onClick={onNew}
        >
          {strings.library.newSetlistShort}
        </button>
      </div>
      {items.length > 0 && <SearchSetlists value={q} onChange={setQ} />}
      <ul className={styles.list}>
        {shown.map((setlist) => (
          <li key={setlist.id}>
            <Link
              to={`/?rep=${encodeURIComponent(setlist.id)}`}
              className={cx(styles.link, setlist.id === selected && styles.active)}
              aria-current={setlist.id === selected ? 'page' : undefined}
            >
              <span className={styles.linkName}>{setlist.name}</span>
              <span className={styles.count}>{setlist.count}</span>
            </Link>
          </li>
        ))}
      </ul>
      {q.trim() && shown.length === 0 && (
        <p className={filterStyles.none}>{strings.library.noSetlist(q.trim())}</p>
      )}
      {items.length === 0 && <p className={styles.hint}>{strings.setlists.noSetlists}</p>}
    </>
  );
}
