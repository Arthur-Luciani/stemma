import { useState } from 'react';

import type { SearchResult } from '../../api/types';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { PreviewButton } from './preview';
import { previewProgress, previewTime, usePreview } from './previewState';
import styles from './Thumbnail.module.css';

interface ThumbnailProps {
  result: Pick<SearchResult, 'thumbnail_url' | 'duration_s' | 'source_url' | 'source_title'>;
  /**
   * `hero` 352×198 (o escolhido no painel do PC), `xl` 144×81 (lista do PC), `md` 128×72 (lista
   * e sheet do celular), `sm` 80×45.
   */
  size?: 'hero' | 'xl' | 'md' | 'sm';
  /** ▶ da prévia de 30 s (#79): só dentro do Adicionar. */
  preview?: boolean;
}

/**
 * Miniatura do vídeo com a duração no canto; sem imagem, o listrado do design. Com `preview`, o
 * ▶ no canto de cima ouve 30 s sem escolher; tocando, a thumb ganha a borda laranja e a barra.
 */
export function Thumbnail({ result, size = 'md', preview = false }: ThumbnailProps) {
  const [failed, setFailed] = useState(false);
  const state = usePreview(result.source_url);
  const showImage = result.thumbnail_url !== null && !failed;
  const withPreview = preview && state.available && size !== 'sm';
  const status = withPreview ? state.status : 'idle';

  let badge: string | null = size !== 'sm' ? formatDuration(result.duration_s) : null;
  if (result.duration_s === null) badge = null;
  if (size === 'hero' && status === 'loading') badge = strings.preview.loading;
  if (size === 'hero' && status === 'playing') badge = previewTime(state.position);

  return (
    <div
      className={cx(styles.thumb, styles[size], status === 'playing' && styles.playing)}
      data-thumb
    >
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
      {withPreview && <PreviewButton result={result} size={size === 'hero' ? 'lg' : 'md'} />}
      {badge !== null && <span className={styles.duration}>{badge}</span>}
      {status === 'playing' && (
        <span
          className={styles.progress}
          style={{ width: `${String(previewProgress(state.position) * 100)}%` }}
        />
      )}
    </div>
  );
}
