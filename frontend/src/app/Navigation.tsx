import { Link } from 'react-router';

import { AboutButton, VersionChip } from '../features/about/AboutEntry';
import { useAddLinkState } from '../features/library/background';
import { YtDlpChip } from '../features/ytdlp/YtDlpNotice';
import { strings } from '../strings';
import { ButtonLink } from '../ui/Button';
import { cx } from '../ui/cx';
import { Logo } from '../ui/Logo';
import styles from './Navigation.module.css';
import { OpenOnPhone } from './OpenOnPhone';

/** Adicionar música (ADR 0020): ação, não aba. Topbar no PC; linha de pé da Biblioteca no celular. */
export function AddButton({ className }: { className?: string }) {
  const state = useAddLinkState();
  return (
    <ButtonLink
      to="/add"
      state={state}
      viewTransition
      variant="primary"
      icon="add"
      framed
      className={cx(styles.add, className)}
    >
      {strings.nav.add}
    </ButtonLink>
  );
}

/**
 * Topbar do PC (60px), sem abas (ADR 0020): logo (vai para a Biblioteca) e, à direita, o chip de
 * versão sempre à vista (#114), o aviso do yt-dlp, "Abrir no celular", Sobre e Adicionar.
 */
export function Topbar() {
  return (
    <header className={styles.topbar}>
      <Link to="/" className={styles.home} aria-label={strings.nav.home}>
        <Logo size={30} />
      </Link>
      <div className={styles.topActions}>
        <VersionChip />
        <YtDlpChip />
        <OpenOnPhone />
        <AboutButton />
        <AddButton className={styles.topAdd} />
      </div>
    </header>
  );
}
