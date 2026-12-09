import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { useGoBack } from '../../app/useGoBack';
import { useUrlParam } from '../../app/useUrlParam';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Modal } from '../../ui/Modal';
import { cx } from '../../ui/cx';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { BudgetContent } from '../cloud/BudgetPage';
import { RestoreContent } from '../cloud/RestorePage';
import { CloudContent } from '../cloud/CloudPage';
import { useClosePanel } from '../cloud/panel';
import cloudStyles from '../cloud/Cloud.module.css';
import styles from './About.module.css';
import { ABOUT_PARAM, LEGACY_UPDATE_PARAM } from './AboutEntry';
import {
  AppSection,
  GpuSection,
  StorageSection,
  ThemeSection,
  YtDlpSection,
} from './AboutSections';

/**
 * As telas do painel do PC: o Sobre e, dentro dele, o Google Drive, o limite de espaço (#190) e a
 * restauração da biblioteca (#176).
 */
type View = 'about' | 'cloud' | 'budget' | 'restore';

const DEPTH: Record<View, number> = { about: 0, cloud: 1, budget: 2, restore: 2 };

/** Qual tela o painel mostra: `/nuvem` e `/nuvem/orcamento` têm URL própria; o Sobre é `?sobre=1`. */
function useView(): View | null {
  const { pathname } = useLocation();
  const [param] = useUrlParam(ABOUT_PARAM);
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  if (path === '/nuvem/orcamento') return 'budget';
  if (path === '/nuvem/restaurar') return 'restore';
  if (path === '/nuvem') return 'cloud';
  return param === '1' ? 'about' : null;
}

/**
 * PC (#83, #190): o Sobre num diálogo de duas colunas em `?sobre=1`, sobre a tela aberta. À
 * esquerda o aplicativo; à direita yt-dlp, armazenamento e aparência. Do Armazenamento, o Google
 * Drive (`/nuvem`) e o limite de espaço (`/nuvem/orcamento`) abrem neste mesmo diálogo, com a
 * troca de tela animada. O ‹ e o back sobem um nível; Esc, ✕ e o véu saem do painel (`useClosePanel`).
 */
export function AboutDialog() {
  const isDesktop = useIsDesktop();
  const [, , closeAbout] = useUrlParam(ABOUT_PARAM);
  const backToAbout = useGoBack('/?sobre=1');
  const backToCloud = useGoBack('/nuvem');
  const closePanel = useClosePanel();
  useLegacyParams(isDesktop);

  const view = useView();
  const open = isDesktop && view !== null;
  // Ao fechar, o painel sai com a última tela (sem piscar o Sobre).
  const [shown, setShown] = useState<View>('about');
  const [forward, setForward] = useState(true);
  if (view && view !== shown) {
    setShown(view);
    setForward(DEPTH[view] >= DEPTH[shown]);
  }
  const current = view ?? shown;

  // Trocar de tela dentro do painel leva o foco para o conteúdo novo (o Modal só foca ao abrir).
  const viewRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && wasOpen.current) viewRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open, current]);

  // ‹ e o back sobem um nível; ✕, Esc e o véu saem do painel de uma vez.
  const up = current === 'about' ? closeAbout : current === 'cloud' ? backToAbout : backToCloud;
  const close = current === 'about' ? closeAbout : closePanel;
  const title =
    current === 'about'
      ? strings.about.title
      : current === 'cloud'
        ? strings.cloud.title
        : current === 'restore'
          ? strings.cloud.restore.title
          : strings.cloud.budget.editTitle;
  const parent =
    current === 'budget' || current === 'restore' ? strings.cloud.title : strings.about.title;

  return (
    <Modal
      open={open}
      onClose={close}
      label={title}
      layerClassName={styles.dialogLayer}
      panelClassName={cx(styles.dialog, current !== 'about' && styles.dialogNarrow)}
    >
      <header className={cx(styles.dialogHead, current !== 'about' && styles.dialogHeadSub)}>
        {current !== 'about' && (
          <Button variant="ghost" icon="chevron_left" iconOnly label={parent} onClick={up} />
        )}
        <h2 className={styles.dialogTitle}>{title}</h2>
        <button type="button" className={styles.close} onClick={close}>
          <span className={styles.key} aria-hidden="true">
            {strings.about.closeHint}
          </span>
          <Icon name="close" size={22} />
          <span className={styles.visuallyHidden}>{strings.common.close}</span>
        </button>
      </header>
      <div
        key={current}
        ref={viewRef}
        tabIndex={-1}
        className={styles.view}
        data-view={current}
        data-direction={forward ? 'forward' : 'back'}
      >
        {current === 'about' ? (
          <div className={styles.columns}>
            <div className={styles.left}>
              <AppSection />
              <GpuSection />
            </div>
            <div className={styles.right}>
              <YtDlpSection />
              <StorageSection />
              <ThemeSection />
            </div>
          </div>
        ) : (
          <div className={styles.subBody}>
            <div className={cx(cloudStyles.content, styles.subContent)}>
              {current === 'cloud' ? (
                <CloudContent />
              ) : current === 'restore' ? (
                <RestoreContent />
              ) : (
                <BudgetContent />
              )}
            </div>
          </div>
        )}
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
