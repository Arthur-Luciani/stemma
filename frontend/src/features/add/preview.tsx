import { useEffect, useState, type ReactNode } from 'react';

import type { SearchResult } from '../../api/types';
import { errorMessage } from '../../app/useErrorToast';
import { PREVIEW_SECONDS, PreviewPlayer } from '../../audio/PreviewPlayer';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { useToast } from '../../ui/toastContext';
import styles from './preview.module.css';
import { PreviewContext, previewProgress, usePreview, usePreviewState } from './previewState';

/**
 * Dono da prévia de 30 s (#79) enquanto o Adicionar está aberto. Ao sair (ou ao separar, que sai
 * do Adicionar), a prévia para e as baixadas são apagadas do PC.
 */
export function PreviewProvider({ children }: { children: ReactNode }) {
  const [preview] = useState(() => new PreviewPlayer());
  const toast = useToast();
  useEffect(() => {
    preview.setErrorHandler((error) => {
      toast.show({ tone: 'bad', message: errorMessage(error) });
    });
    return () => {
      preview.setErrorHandler(null);
      preview.dispose();
    };
  }, [preview, toast]);
  return <PreviewContext.Provider value={preview}>{children}</PreviewContext.Provider>;
}

/** 3×3 LEDs acendendo espalhados enquanto o PC baixa o trecho. */
export function PreviewLeds() {
  return (
    <span className={styles.leds} aria-hidden="true">
      {Array.from({ length: 9 }, (_, cell) => (
        <span key={cell} className={styles.led} data-led={cell} />
      ))}
    </span>
  );
}

/** ▶ no canto da thumb: toca a prévia, mostra os LEDs baixando e o ❚❚ tocando. */
export function PreviewButton({
  result,
  size,
}: {
  result: Pick<SearchResult, 'source_url' | 'source_title'>;
  size: 'md' | 'lg';
}) {
  const { status, toggle } = usePreview(result.source_url);
  const label =
    status === 'playing'
      ? strings.preview.stop(result.source_title)
      : status === 'loading'
        ? strings.preview.cancel(result.source_title)
        : strings.preview.play(result.source_title);
  return (
    <button
      type="button"
      className={cx(styles.button, styles[size])}
      aria-label={label}
      data-preview={status}
      onClick={(event) => {
        // A linha inteira escolhe o resultado; o ▶ só ouve.
        event.stopPropagation();
        toggle();
      }}
    >
      {status === 'loading' ? (
        <PreviewLeds />
      ) : (
        <Icon name={status === 'playing' ? 'pause' : 'play_arrow'} filled size={24} />
      )}
    </button>
  );
}

/**
 * Celular: barra da prévia no pé da lista ("Baixando os primeiros 30 s…" ou "Prévia · 0:12 /
 * 0:30"), com o título e o ■ para parar.
 */
export function PreviewBar({ results }: { results: SearchResult[] }) {
  const { player, url, status, position } = usePreviewState();
  const result = results.find((r) => r.source_url === url);
  if (!player || status === 'idle' || !result) return null;
  return (
    <div className={styles.bar} role="status">
      <span className={styles.barText}>
        <span className={styles.barLabel}>
          {status === 'loading'
            ? strings.preview.loading
            : strings.preview.position(
                formatDuration(Math.floor(position)),
                formatDuration(PREVIEW_SECONDS),
              )}
        </span>
        <span className={styles.barTitle}>{result.source_title}</span>
      </span>
      <button
        type="button"
        className={styles.stop}
        aria-label={strings.preview.stopBar}
        onClick={() => {
          player.stop();
        }}
      >
        <Icon name="stop" filled size={24} />
      </button>
      {status === 'playing' && (
        <span
          className={styles.barProgress}
          style={{ width: `${String(previewProgress(position) * 100)}%` }}
        />
      )}
    </div>
  );
}
