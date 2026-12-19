import { Link } from 'react-router';

import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { InfoGlyph } from '../../ui/Emblem';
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

/**
 * PC: o chip de versão da topbar, sempre à vista (#114, painel): "vX disponível" (ponto laranja),
 * "Atualizando…" ou a versão instalada. Abre o diálogo do Sobre.
 */
export function VersionChip() {
  const { data } = useSystemUpdate();
  const view = data ? updateView(data) : null;
  const [, open] = useUrlParam(ABOUT_PARAM);
  if (!data || !view) return null;
  const notice = showsNotice(view) ? view : null;
  const installed = view.kind === 'updated' ? view.version : data.current_version;
  return (
    <button
      type="button"
      className={cx(styles.chip, styles.plain)}
      aria-haspopup="dialog"
      aria-label={notice ? undefined : strings.about.versionLabel(installed)}
      onClick={() => {
        open('1');
      }}
    >
      {notice ? (
        <ChipInner running={notice.kind === 'running'} target={notice.target} />
      ) : (
        <span className={styles.chipInner}>v{installed}</span>
      )}
    </button>
  );
}

/** PC: o ⓘ da topbar (o "i" no quadrado, #287) abre o diálogo do Sobre. */
export function AboutButton() {
  const [, open] = useUrlParam(ABOUT_PARAM);
  return (
    <Button
      variant="ghost"
      icon={<InfoGlyph size={22} />}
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
        <InfoGlyph />
        {ytdlp.show && <span className={cx(styles.dot, styles.infoDot)} aria-hidden="true" />}
      </Link>
    </span>
  );
}
