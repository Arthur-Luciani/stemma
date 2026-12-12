import { useRef, type ReactNode } from 'react';

import styles from './Collapse.module.css';
import { usePresence } from './usePresence';

/**
 * Expandir e recolher curto (#230): a seção abre e fecha em `grid-template-rows` (0fr ↔ 1fr),
 * sem animar `height`, e o conteúdo faz fade junto. Monta ao abrir e só desmonta depois da saída
 * (`usePresence`); sem animação (jsdom), some na hora. Quem está saindo não recebe toque.
 */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, closing } = usePresence(open, ref);
  if (!mounted) return null;
  return (
    <div ref={ref} className={styles.collapse} data-state={closing ? 'closing' : 'open'}>
      <div className={styles.inner}>{children}</div>
    </div>
  );
}
