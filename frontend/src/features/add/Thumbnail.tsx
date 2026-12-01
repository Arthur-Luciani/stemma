import { useState } from 'react';

import type { SearchResult } from '../../api/types';
import { formatDuration } from '../../lib/format';
import { cx } from '../../ui/cx';
import styles from './Thumbnail.module.css';

interface ThumbnailProps {
  result: Pick<SearchResult, 'thumbnail_url' | 'duration_s'>;
  /**
   * `hero` 352×198 (o escolhido no painel do PC), `xl` 144×81 (lista do PC), `md` 112×63 (lista
   * do celular), `sm` 80×45 (sheet).
   */
  size?: 'hero' | 'xl' | 'md' | 'sm';
}

/** Miniatura do vídeo com a duração no canto; sem imagem, o listrado do design. */
export function Thumbnail({ result, size = 'md' }: ThumbnailProps) {
  const [failed, setFailed] = useState(false);
  const showImage = result.thumbnail_url !== null && !failed;
  return (
    <div className={cx(styles.thumb, styles[size])} data-thumb>
      {showImage && (
        <img
          src={result.thumbnail_url ?? undefined}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className={styles.image}
          onError={() => {
            setFailed(true);
          }}
        />
      )}
      {size !== 'sm' && result.duration_s !== null && (
        <span className={styles.duration}>{formatDuration(result.duration_s)}</span>
      )}
    </div>
  );
}
