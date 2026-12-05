import { useEffect, useId, useRef, useState } from 'react';

import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { useDebounced } from '../add/hooks';
import { artistKey, useArtistOptions } from './hooks';
import styles from './LibraryFilters.module.css';

/**
 * Chip dos filtros compactos do celular (#78, painel): o valor escolhido (ou o nome do filtro) e
 * ▾; em tinta cheia quando filtra. Abre a gaveta do filtro.
 */
export function FilterChip({
  label,
  active = false,
  onClick,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(styles.chip, active && styles.chipActive)}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      <span className={styles.chipLabel}>{label}</span>
      <Icon name="expand_more" size={18} />
    </button>
  );
}

/** Opção de uma gaveta de filtro: caixa de marcar, nome e a contagem (quando há). */
export function FilterOption({
  label,
  count,
  selected,
  onSelect,
}: {
  label: string;
  count?: number;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(styles.option, selected && styles.optionSelected)}
      aria-pressed={selected}
      aria-label={count === undefined ? undefined : strings.library.filterWithCount(label, count)}
      onClick={onSelect}
    >
      <span className={cx(styles.check, selected && styles.checkOn)} aria-hidden="true" />
      <span className={styles.optionLabel}>{label}</span>
      {count !== undefined && <span className={styles.optionCount}>{count}</span>}
    </button>
  );
}

/**
 * Busca e lista de artistas com a contagem (#78), da gaveta do celular e do popover do PC. A busca
 * vai ao servidor; sem busca, "Todos os artistas" e os mais usados.
 */
export function ArtistOptions({
  selected,
  onPick,
}: {
  /** Artista do filtro (como está na URL), ou vazio. */
  selected: string;
  onPick: (artist: string) => void;
}) {
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim(), 250);
  const artists = useArtistOptions(query, true);
  const items = artists.data ?? [];
  const key = artistKey(selected);
  return (
    <div className={styles.artists}>
      <label className={styles.search}>
        <Icon name="search" size={18} />
        <input
          type="search"
          className={styles.searchInput}
          aria-label={strings.library.searchArtist}
          placeholder={strings.library.searchArtist}
          value={q}
          onChange={(event) => {
            setQ(event.target.value);
          }}
        />
      </label>
      <div className={styles.options}>
        {!query && (
          <FilterOption
            label={strings.library.allArtists}
            selected={!selected}
            onSelect={() => {
              onPick('');
            }}
          />
        )}
        {items.map((artist) => (
          <FilterOption
            key={artist.name}
            label={artist.name}
            count={artist.sessions}
            selected={artistKey(artist.name) === key}
            onSelect={() => {
              onPick(artist.name);
            }}
          />
        ))}
        {query && artists.isSuccess && !artists.isPlaceholderData && items.length === 0 && (
          <p className={styles.none}>{strings.library.noArtist(query)}</p>
        )}
      </div>
    </div>
  );
}

/**
 * Artista ▾ do PC (#78, painel): tecla de 48px ao lado da ordenação que abre um popover com a
 * busca. Escolher filtra e fecha; Esc e clique fora fecham.
 */
export function ArtistPopover({
  selected,
  onPick,
}: {
  selected: string;
  onPick: (artist: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLInputElement>('[role="dialog"] input')?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className={styles.wrap}>
      <button
        ref={trigger}
        type="button"
        className={cx(styles.trigger, selected && styles.chipActive)}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((v) => !v);
        }}
      >
        <span className={styles.chipLabel}>{selected || strings.library.artist}</span>
        <Icon name="expand_more" size={18} />
      </button>
      {open && (
        <div id={id} role="dialog" aria-label={strings.library.artist} className={styles.popover}>
          <ArtistOptions
            selected={selected}
            onPick={(artist) => {
              setOpen(false);
              trigger.current?.focus();
              onPick(artist);
            }}
          />
        </div>
      )}
    </div>
  );
}
