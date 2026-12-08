import { Navigate } from 'react-router';

import { useGoBack } from '../../app/useGoBack';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { useIsDesktop } from '../../ui/useMediaQuery';
import styles from './About.module.css';
import { ABOUT_PARAM } from './AboutEntry';
import {
  AppSection,
  CloudSection,
  DiskSection,
  GpuSection,
  ThemeSection,
  YtDlpSection,
} from './AboutSections';

/**
 * `/sobre` (#83): o Sobre em tela cheia no celular. No PC ele é um diálogo (`?sobre=1`) sobre a
 * Biblioteca. O ‹ volta como o do Adicionar (ADR 0020).
 */
export function AboutPage() {
  const isDesktop = useIsDesktop();
  const goBack = useGoBack('/');
  if (isDesktop) return <Navigate to={`/?${ABOUT_PARAM}=1`} replace />;
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.nav.backToLibrary}
          onClick={goBack}
        />
        <h1 className={styles.title}>{strings.about.title}</h1>
      </header>
      <div className={styles.content}>
        <AppSection />
        <GpuSection />
        <YtDlpSection />
        <CloudSection />
        <DiskSection />
        <ThemeSection />
      </div>
    </div>
  );
}
