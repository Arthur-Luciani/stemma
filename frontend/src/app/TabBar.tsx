import type { ComponentType, MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';

import { strings } from '../strings';
import { cx } from '../ui/cx';
import { MetronomeEmblem, SheetEmblem, VinylEmblem } from '../ui/Emblem';
import styles from './TabBar.module.css';
import { TABS, tabForPath, tabMove, type TabId } from './tabs';

const EMBLEMS: Record<TabId, ComponentType<{ active?: boolean; size?: number }>> = {
  musicas: VinylEmblem,
  partituras: SheetEmblem,
  pratica: MetronomeEmblem,
};

/** Clique comum (sem Ctrl, Shift…): o resto fica com o navegador (abrir em outra aba). */
function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * As abas das três seções (ADR 0038): no pé do celular (`bottom`) e na topbar do PC (`top`),
 * ao lado do logo. A aba ativa vem do caminho; o toque segue as regras de histórico de `tabMove`.
 */
export function TabBar({ placement }: { placement: 'bottom' | 'top' }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const current = tabForPath(pathname);
  return (
    <nav className={cx(styles.bar, styles[placement])} aria-label={strings.tabs.label}>
      {TABS.map((tab) => {
        const active = tab.id === current;
        const Emblem = EMBLEMS[tab.id];
        return (
          <Link
            key={tab.id}
            to={tab.root}
            className={cx(styles.tab, active && styles.active)}
            aria-current={active ? 'page' : undefined}
            onClick={(event) => {
              if (!plainClick(event)) return;
              event.preventDefault();
              const move = tabMove(pathname, tab);
              if (move !== 'none') void navigate(tab.root, { replace: move === 'replace' });
            }}
          >
            <Emblem active={active} size={placement === 'bottom' ? 30 : 26} />
            <span className={styles.label}>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
