import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { Icon } from '../../ui/Icon';
import { Modal } from '../../ui/Modal';
import { useIsDesktop } from '../../ui/useMediaQuery';
import styles from './About.module.css';
import { ABOUT_PARAM, LEGACY_UPDATE_PARAM } from './AboutEntry';
import {
  AppSection,
  CloudSection,
  DiskSection,
  GpuSection,
  ThemeSection,
  YtDlpSection,
} from './AboutSections';

/**
 * PC (#83): o Sobre num diálogo de duas colunas em `?sobre=1`, sobre a tela aberta. À esquerda o
 * aplicativo; à direita yt-dlp, disco e aparência. Esc, ✕ e o back fecham.
 */
export function AboutDialog() {
  const isDesktop = useIsDesktop();
  const [param, , close] = useUrlParam(ABOUT_PARAM);
  useLegacyParams(isDesktop);
  return (
    <Modal
      open={isDesktop && param === '1'}
      onClose={close}
      label={strings.about.title}
      layerClassName={styles.dialogLayer}
      panelClassName={styles.dialog}
    >
      <header className={styles.dialogHead}>
        <h2 className={styles.dialogTitle}>{strings.about.title}</h2>
        <button type="button" className={styles.close} onClick={close}>
          <span className={styles.key} aria-hidden="true">
            {strings.about.closeHint}
          </span>
          <Icon name="close" size={22} />
          <span className={styles.visuallyHidden}>{strings.common.close}</span>
        </button>
      </header>
      <div className={styles.columns}>
        <div className={styles.left}>
          <AppSection />
          <GpuSection />
        </div>
        <div className={styles.right}>
          <YtDlpSection />
          <CloudSection />
          <DiskSection />
          <ThemeSection />
        </div>
      </div>
    </Modal>
  );
}

/**
 * Links antigos (`?atualizacao=1`, do sheet da F5c) e o `?sobre=1` aberto no celular vão para o
 * Sobre de cada tamanho, sem empilhar.
 */
function useLegacyParams(isDesktop: boolean) {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const legacy = params.has(LEGACY_UPDATE_PARAM);
    if (!legacy && !(params.has(ABOUT_PARAM) && !isDesktop)) return;
    if (!isDesktop) {
      void navigate('/sobre', { replace: true });
      return;
    }
    params.delete(LEGACY_UPDATE_PARAM);
    params.set(ABOUT_PARAM, '1');
    void navigate(
      { search: params.toString() },
      { replace: true, state: location.state as unknown },
    );
  }, [location.search, location.state, isDesktop, navigate]);
}
