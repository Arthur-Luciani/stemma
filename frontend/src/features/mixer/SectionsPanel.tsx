import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import type { AudioEngine } from '../../audio/AudioEngine';
import {
  EdgeButtons,
  FineTransport,
  SectionDialogs,
  SectionHint,
  SectionList,
  SectionListHead,
  SectionSummary,
} from './SectionParts';
import { useSectionDialogs } from './sectionDialogs';
import styles from './SectionsPanel.module.css';
import type { SectionEditor } from './useSectionEditor';

/**
 * Coluna Trechos do mixer do PC (R20-PC, #138): a lista segue o ciclo de três toques (#160);
 * Novo trecho / Cancelar (Esc); o trecho com as pontas; −0,1/+0,1 (⇧← ⇧→) e Começo aqui / Fim
 * aqui (A e B), com ou sem trecho em loop. O editor (e o loop) é do `MixerScreen`, que também
 * liga as teclas.
 */
export function SectionsPanel({
  editor,
  engine,
  className,
}: {
  editor: SectionEditor;
  engine: AudioEngine | null;
  className?: string;
}) {
  const dialogs = useSectionDialogs();
  return (
    <aside className={cx(styles.panel, className)} aria-label={strings.sections.title}>
      <SectionListHead editor={editor} variant="pc" />
      <div className={styles.listWrap}>
        <SectionList editor={editor} engine={engine} peaks={{}} duration={0} variant="pc" />
      </div>
      <div className={styles.spacer} />
      <SectionSummary editor={editor} engine={engine} variant="pc" onEdit={dialogs.openEdit} />
      <FineTransport editor={editor} engine={engine} variant="pc" />
      <EdgeButtons editor={editor} variant="pc" onName={dialogs.openNew} />
      <SectionHint editor={editor} className={styles.hint} />
      <SectionDialogs editor={editor} />
    </aside>
  );
}
