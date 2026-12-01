import { Link } from 'react-router';

import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { Spinner } from '../../ui/Spinner';
import { useSystemUpdate } from '../update/hooks';
import { showsNotice, updateView } from '../update/status';
import { useYtDlpNotice } from '../ytdlp/hooks';
import styles from './About.module.css';

/** Diálogo do Sobre no PC (`?sobre=1`; o back fecha). */
export const ABOUT_PARAM = 'sobre';
/** O sheet de atualização da F5c (`?atualizacao=1`): links antigos levam ao Sobre. */
export const LEGACY_UPDATE_PARAM = 'atualizacao';

/** Versão nova ou atualização em andamento: o chip "vX disponível" / "Atualizando…". */
function useUpdateNotice() {
  const { data } = useSystemUpdate();
  const view = data ? updateView(data) : null;
  return view && showsNotice(view) ? view : null;
}

function ChipInner({ running, target }: { running: boolean; target: string }) {
  return (
    <span className={styles.chipInner}>
      {running ? <Spinner size={18} /> : <span className={styles.dot} aria-hidden="true" />}
      {running ? strings.update.updating : strings.update.available(target)}
    </span>
  );
}

/** PC: chip na topbar (versão nova) que abre o diálogo do Sobre. */
export function UpdateChip() {
  const view = useUpdateNotice();
  const [, open] = useUrlParam(ABOUT_PARAM);
  if (!view) return null;
  return (
    <button
      type="button"
      className={styles.chip}
      aria-haspopup="dialog"
      onClick={() => {
        open('1');
      }}
    >
      <ChipInner running={view.kind === 'running'} target={view.target} />
    </button>
  );
}

/** PC: o ⓘ da topbar abre o diálogo do Sobre. */
export function AboutButton() {
  const [, open] = useUrlParam(ABOUT_PARAM);
  return (
    <Button
      variant="ghost"
      icon="info"
      iconOnly
      label={strings.about.title}
      aria-haspopup="dialog"
      onClick={() => {
        open('1');
      }}
    />
  );
}

/**
 * Celular: no cabeçalho da Biblioteca, o chip "vX disponível" e o ⓘ, que abrem o Sobre em tela
 * cheia (`/sobre`). O yt-dlp desatualizado põe um ponto no ⓘ (as faixas do topo saíram, #83).
 */
export function AboutLinks() {
  const view = useUpdateNotice();
  const ytdlp = useYtDlpNotice();
  return (
    <span className={styles.links}>
      {view && (
        <Link to="/sobre" className={styles.chip}>
          <ChipInner running={view.kind === 'running'} target={view.target} />
        </Link>
      )}
      <Link
        to="/sobre"
        className={styles.info}
        aria-label={ytdlp.show ? strings.about.staleLabel : strings.about.title}
      >
        <Icon name="info" size={24} />
        {ytdlp.show && <span className={cx(styles.dot, styles.infoDot)} aria-hidden="true" />}
      </Link>
    </span>
  );
}
