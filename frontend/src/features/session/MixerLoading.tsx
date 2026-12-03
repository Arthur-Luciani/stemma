import type { Session } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { Spinner } from '../../ui/Spinner';
import { useIsDesktop } from '../../ui/useMediaQuery';
import styles from './MixerLoading.module.css';
import { SessionCover } from './SessionCover';

/**
 * A música pronta aberta direto, enquanto o mix e os stems carregam (em geral durante a porta):
 * só o cabeçalho do mixer, com o ícone onde a porta pousa (ADR 0024). Substitui o esqueleto em
 * 100% (#92, #116), que saiu com a tela de acompanhamento (ADR 0026).
 */
export function MixerLoading({ session }: { session: Session }) {
  const goBack = useGoBack('/');
  const isDesktop = useIsDesktop();
  return (
    <div className={styles.loading} aria-busy="true">
      <div className={styles.head}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.mixer.back}
          onClick={goBack}
        />
        <SessionCover session={session} size={isDesktop ? 72 : 44} doorTarget />
        <div className={styles.names}>
          <h1 className={styles.title}>{session.title}</h1>
          <p className={styles.meta}>
            {session.artist} · <span className={styles.mono}>{session.code}</span>
          </p>
        </div>
      </div>
      <p className={styles.wait} role="status">
        <Spinner />
        {strings.session.track.loading}
      </p>
    </div>
  );
}
