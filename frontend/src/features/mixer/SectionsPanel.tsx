import { useState } from 'react';

import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { SectionDialog, SectionEdges, SectionList } from './SectionParts';
import styles from './SectionsPanel.module.css';
import type { SectionEditor } from './useSectionEditor';

/**
 * Coluna Trechos do mixer do PC: a lista liga o loop; com um trecho ativo, Marcar aqui A/B e
 * ±0,1. O editor (e o loop) é do `DesktopMixer`, que também liga as teclas A e B.
 */
export function SectionsPanel({
  editor,
  className,
}: {
  editor: SectionEditor;
  className?: string;
}) {
  const { sections, active } = editor;
  const [editing, setEditing] = useState(false);

  return (
    <aside className={cx(styles.panel, className)} aria-label={strings.sections.title}>
      <div className={styles.head}>
        <h2 className={styles.title}>{strings.sections.title}</h2>
        <Button
          variant="secondary"
          size="sm"
          disabled={editor.creating || sections === null}
          onClick={editor.create}
        >
          {strings.sections.createPc}
        </Button>
      </div>

      <div className={styles.listWrap}>
        {sections && sections.length === 0 ? (
          <p className={styles.note}>{strings.sections.empty}</p>
        ) : (
          <SectionList
            variant="pc"
            sections={sections ?? []}
            activeId={active?.id ?? null}
            onToggle={editor.toggle}
          />
        )}
      </div>

      {active ? (
        <div className={styles.adjust}>
          <div className={styles.adjustHead}>
            <span className={styles.adjustLabel}>{strings.sections.adjust(active.name)}</span>
            <Button
              variant="ghost"
              size="sm"
              icon="edit"
              iconOnly
              label={strings.sections.edit(active.name)}
              onClick={() => {
                setEditing(true);
              }}
            />
          </div>
          <SectionEdges section={active} onMark={editor.mark} onNudge={editor.nudge} />
          <p className={styles.hint} aria-live="polite">
            {editor.hint}
          </p>
        </div>
      ) : (
        <p className={styles.note}>{strings.sections.noActive}</p>
      )}

      {editing && active && (
        <SectionDialog
          section={active}
          onClose={() => {
            setEditing(false);
          }}
          onRename={(name) => {
            editor.rename(active.id, name);
          }}
          onRemove={() => {
            editor.remove(active.id);
          }}
        />
      )}
    </aside>
  );
}
