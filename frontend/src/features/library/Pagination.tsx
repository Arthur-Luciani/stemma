import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { pageItems } from './pagination';
import styles from './Pagination.module.css';

/** Paginação da tabela do PC (#114): ‹ 1 2 … › centralizada, com "1–8 de N". */
export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const count = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className={styles.nav} aria-label={strings.library.pages}>
      {count > 1 && (
        <span className={styles.buttons}>
          <button
            type="button"
            className={styles.step}
            aria-label={strings.library.prevPage}
            disabled={page <= 1}
            onClick={() => {
              onChange(page - 1);
            }}
          >
            ‹
          </button>
          {pageItems(page, count).map((item, index) =>
            item === 'gap' ? (
              <span key={`gap-${String(index)}`} className={styles.gap} aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                className={cx(styles.page, item === page && styles.current)}
                aria-label={strings.library.pageN(item)}
                aria-current={item === page ? 'page' : undefined}
                onClick={() => {
                  onChange(item);
                }}
              >
                {item}
              </button>
            ),
          )}
          <button
            type="button"
            className={styles.step}
            aria-label={strings.library.nextPage}
            disabled={page >= count}
            onClick={() => {
              onChange(page + 1);
            }}
          >
            ›
          </button>
        </span>
      )}
      <span className={styles.range}>{strings.library.range(from, to, total)}</span>
    </nav>
  );
}
