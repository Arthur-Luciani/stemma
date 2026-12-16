import { useRef, useState } from 'react';

import { usePresence } from '../../ui/usePresence';

/**
 * O selo do estado do Treino (#249): "96 → 120 BPM · Clique" numa etiqueta laranja; o estilo é de
 * quem o usa (puxador e gaveta). Aparece e some com um fade curto (`[data-state='closing']`);
 * trocar o texto não pisca. Fica com o último texto enquanto sai.
 */
export function Seal({ summary, className }: { summary: string | null; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [last, setLast] = useState(summary);
  if (summary !== null && summary !== last) setLast(summary);
  const { mounted, closing } = usePresence(summary !== null, ref);
  if (!mounted) return null;
  return (
    <span ref={ref} className={className} data-seal="" data-state={closing ? 'closing' : 'open'}>
      {summary ?? last}
    </span>
  );
}
