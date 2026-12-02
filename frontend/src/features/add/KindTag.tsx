import type { VideoKind } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import styles from './KindTag.module.css';

/**
 * Etiqueta do tipo de vídeo (#79), estimada pelo servidor pelo título e pelo canal. O áudio do
 * álbum (provável estúdio) vem em tinta cheia; clipe e ao vivo com borda; cover e o sem pista,
 * tracejados.
 */
export function KindTag({ kind }: { kind: VideoKind }) {
  return (
    <span className={cx(styles.tag, styles[kind])} data-kind={kind}>
      {strings.add.kinds[kind]}
    </span>
  );
}
