import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import type { Stem, StemPeaks } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { LedWave } from '../../ui/LedWave';
import { TextField } from '../../ui/TextField';
import { useHoldRepeat } from './holdRepeat';
import { useLiveText, usePlaybackState } from './hooks';
import styles from './SectionParts.module.css';
import {
  formatSectionRange,
  formatSectionTime,
  formatSeconds,
  MAX_SECTION_NAME,
  useSectionsHere,
} from './sections';
import type { SectionEditor } from './useSectionEditor';
import { useSectionDialogs } from './sectionDialogs';
import { SECTION_CREATE, SECTION_EDIT } from './views';
import { stemPeaksMap } from './waveBrightness';

/** Celular (`phone`) ou a coluna do mixer do PC (`pc`). */
export type SectionsVariant = 'phone' | 'pc';

interface SectionListProps {
  editor: SectionEditor;
  engine: AudioEngine | null;
  peaks: Partial<Record<Stem, StemPeaks>>;
  duration: number;
  variant: SectionsVariant;
  className?: string;
}

/**
 * Lista dos trechos (R20): tocar segue o ciclo de três toques (#160): vai para o começo, liga o
 * loop, desliga. Todo trecho sob o cursor (vários, se se sobrepõem) ganha "· agora", também no PC.
 * No celular, cada linha tem a própria onda em LED (só o pedaço do trecho). O recém-criado pisca
 * uma vez.
 */
export function SectionList({
  editor,
  engine,
  peaks,
  duration,
  variant,
  className,
}: SectionListProps) {
  const { sections, active, freshId, creating } = editor;
  const list = useMemo(() => sections ?? [], [sections]);
  const phone = variant !== 'pc';
  const current = useSectionsHere(engine, list);
  const { vocals, drums, bass, other } = peaks;
  const map = useMemo(
    () => stemPeaksMap({ vocals, drums, bass, other }),
    [vocals, drums, bass, other],
  );

  if (sections && sections.length === 0) {
    return <p className={cx(styles.empty, className)}>{strings.sections.empty}</p>;
  }
  return (
    <ul className={cx(styles.list, styles[variant], className)} aria-label={strings.sections.list}>
      {list.map((section, index) => {
        const on = section.id === active?.id;
        const inside = !on && current.includes(index);
        // Criando, o "· agora" some (a atenção é do rascunho), mas o rótulo diz o que o toque faz.
        const here = inside && !creating;
        const range = formatSectionRange(section);
        const tag = on ? strings.sections.rowLoop : here ? strings.sections.rowHere : null;
        return (
          <li key={section.id}>
            <button
              type="button"
              className={cx(
                styles.row,
                on && styles.on,
                here && styles.here,
                !on && section.id === freshId && styles.fresh,
              )}
              aria-pressed={on}
              aria-label={strings.sections.rowLabel(
                section.name,
                range,
                on ? 'on' : inside ? 'here' : 'away',
              )}
              onClick={() => {
                editor.tap(section.id);
              }}
            >
              <span className={styles.num} aria-hidden="true">
                {index + 1}
              </span>
              <span className={styles.text} aria-hidden="true">
                <span className={styles.name}>{section.name}</span>
                <span className={styles.range}>{tag ? `${range} · ${tag}` : range}</span>
              </span>
              {phone && (
                <LedWave
                  mode="stack"
                  className={styles.mini}
                  peaks={map}
                  window={{ a: section.start_s, b: section.end_s }}
                  duration={duration}
                  rows={3}
                  cell={4}
                />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** "Trechos da música · N trechos" e o link Novo trecho (que vira Cancelar criando). */
export function SectionListHead({
  editor,
  variant,
  className,
}: {
  editor: SectionEditor;
  variant: SectionsVariant;
  className?: string;
}) {
  const { sections, creating } = editor;
  const pc = variant === 'pc';
  return (
    <div className={cx(styles.listHead, styles[variant], className)}>
      <span className={styles.listTitle}>
        {pc ? (
          <h2 className={styles.pcTitle}>{strings.sections.title}</h2>
        ) : (
          <span className={styles.listLabel}>{strings.sections.list}</span>
        )}
        {sections && (
          <span className={styles.count}>{strings.sections.count(sections.length)}</span>
        )}
      </span>
      <button
        type="button"
        className={styles.link}
        disabled={sections === null}
        onClick={creating ? editor.cancel : editor.newSection}
      >
        {creating ? strings.sections.cancel : strings.sections.create}
        {pc && creating && (
          <kbd className={styles.kbd} aria-hidden="true">
            Esc
          </kbd>
        )}
      </button>
    </div>
  );
}

/**
 * O trecho: nome (com o lápis, em loop), o estado e a duração, e as pontas só para leitura
 * (quem mexe é o cursor). No rascunho, o fim e a duração seguem o cursor fora do React.
 */
export function SectionSummary({
  editor,
  engine,
  variant,
  onEdit,
  className,
}: {
  editor: SectionEditor;
  engine: AudioEngine | null;
  variant: SectionsVariant;
  onEdit: () => void;
  className?: string;
}) {
  const { active, creating, draft } = editor;
  const liveEnd = useRef<HTMLSpanElement>(null);
  const liveNote = useRef<HTMLSpanElement>(null);
  const following = draft !== null && draft.end === null ? draft.start : null;
  // Sem fim gravado, o fim e a duração do rascunho são o cursor (só depois do começo).
  const endText = useCallback(
    (position: number) =>
      following !== null && position > following ? formatSectionTime(position) : '',
    [following],
  );
  const noteText = useCallback(
    (position: number) =>
      strings.sections.noteDraft(formatSeconds(Math.max(0, position - (following ?? 0)))),
    [following],
  );
  useLiveText(engine, liveEnd, following !== null ? endText : null);
  useLiveText(engine, liveNote, following !== null ? noteText : null);

  const name = creating
    ? strings.sections.newSection
    : (active?.name ?? strings.sections.wholeSong);
  const note = draft
    ? draft.end !== null
      ? strings.sections.noteDraft(formatSeconds(draft.end - draft.start))
      : null
    : creating
      ? strings.sections.noteNoStart
      : active
        ? strings.sections.noteLoop(formatSeconds(active.end_s - active.start_s))
        : strings.sections.noteNoLoop;
  const start = active?.start_s ?? draft?.start ?? null;
  const end = active ? active.end_s : (draft?.end ?? null);
  const guide = draft
    ? strings.sections.guideDraft
    : creating
      ? strings.sections.guideNew
      : active
        ? strings.sections.guideActive
        : strings.sections.guideIdle;

  return (
    <div className={cx(styles.summary, styles[variant], className)}>
      <div className={styles.summaryHead}>
        <span className={styles.summaryName}>
          <h2 className={styles.sectionName}>{name}</h2>
          {active && !creating && (
            <Button
              variant="ghost"
              size="sm"
              icon="edit"
              iconOnly
              label={strings.sections.edit(active.name)}
              className={styles.pencil}
              onClick={onEdit}
            />
          )}
        </span>
        <span ref={note === null ? liveNote : undefined} className={styles.note}>
          {note}
        </span>
      </div>
      {(active || creating) && (
        <div className={styles.edges}>
          <span className={styles.edge}>
            <span className={styles.edgeLabel}>{strings.sections.start}</span>
            <span className={styles.edgeTime} data-empty={start === null || undefined}>
              {start === null ? strings.sections.noTime : formatSectionTime(start)}
            </span>
          </span>
          <span className={styles.edge}>
            <span className={styles.edgeLabel}>{strings.sections.end}</span>
            {following !== null ? (
              <span ref={liveEnd} className={cx(styles.edgeTime, styles.liveEnd)} />
            ) : (
              <span className={styles.edgeTime} data-empty={end === null || undefined}>
                {end === null ? strings.sections.noTime : formatSectionTime(end)}
              </span>
            )}
          </span>
        </div>
      )}
      {variant !== 'pc' && (
        <p className={styles.guide} data-guide={draft ? 'draft' : creating ? 'new' : 'rest'}>
          {guide}
        </p>
      )}
    </div>
  );
}

/** O aviso da última ação. */
export function SectionHint({ editor, className }: { editor: SectionEditor; className?: string }) {
  return (
    <p className={cx(styles.hint, className)} role="status" aria-live="polite">
      {editor.hint}
    </p>
  );
}

/**
 * Começo aqui e Fim aqui: sempre os mesmos dois botões, gravando no cursor. Criando, o começo
 * abre o rascunho e o fim pede o nome; com um trecho em loop, ajustam as pontas dele. A próxima
 * ponta a gravar fica em laranja; sem começo, o Fim aqui fica tracejado (e só avisa).
 */
export function EdgeButtons({
  editor,
  variant,
  onName,
  className,
}: {
  editor: SectionEditor;
  variant: SectionsVariant;
  /** O Fim aqui fechou um rascunho: abrir o diálogo do nome. */
  onName: () => void;
  className?: string;
}) {
  const { active, draft } = editor;
  const name = active?.name ?? null;
  const drafting = draft !== null;
  const endOff = !active && !drafting;
  const pc = variant === 'pc';
  // Até a lista chegar, nada a marcar (como o Novo trecho).
  const loading = editor.sections === null;
  return (
    <div className={cx(styles.edgeButtons, styles[variant], className)}>
      <button
        type="button"
        className={cx(styles.edgeButton, active || drafting ? styles.plain : styles.next)}
        aria-label={strings.sections.startLabel(name, drafting)}
        disabled={loading}
        onClick={editor.markStart}
      >
        {!pc && <span className={cx(styles.bracket, styles.bracketStart)} aria-hidden="true" />}
        {strings.sections.startHere}
        {pc && (
          <kbd className={styles.kbd} aria-hidden="true">
            A
          </kbd>
        )}
      </button>
      <button
        type="button"
        className={cx(
          styles.edgeButton,
          drafting ? styles.next : endOff ? styles.off : styles.plain,
        )}
        aria-label={strings.sections.endLabel(name, drafting)}
        aria-disabled={endOff || undefined}
        disabled={loading}
        onClick={() => {
          if (editor.markEnd()) onName();
        }}
      >
        {!pc && <span className={cx(styles.bracket, styles.bracketEnd)} aria-hidden="true" />}
        {strings.sections.endHere}
        {pc && (
          <kbd className={styles.kbd} aria-hidden="true">
            B
          </kbd>
        )}
      </button>
    </div>
  );
}

/**
 * Transporte dos Trechos: o −5/+5 vira −0,1/+0,1, que move o cursor e pausa; segurar repete e
 * acelera (`useHoldRepeat`). No PC, só os dois passos (o play é o do transporte do mixer).
 */
export function FineTransport({
  editor,
  engine,
  variant,
  className,
}: {
  editor: SectionEditor;
  engine: AudioEngine | null;
  variant: SectionsVariant;
  className?: string;
}) {
  const { holding, handlers } = useHoldRepeat(editor.step);
  const state = usePlaybackState(engine);
  const playing = state === 'playing' || state === 'buffering';
  const pc = variant === 'pc';
  const stepButton = (dir: -1 | 1) => (
    <button
      type="button"
      className={cx(styles.fine, holding === dir && styles.holding)}
      aria-label={dir < 0 ? strings.sections.minusLabel : strings.sections.plusLabel}
      title={pc ? (dir < 0 ? '⇧←' : '⇧→') : undefined}
      disabled={!engine}
      {...handlers(dir)}
    >
      <span aria-hidden="true">
        {holding === dir
          ? dir < 0
            ? strings.sections.holdBack
            : strings.sections.holdForward
          : dir < 0
            ? strings.sections.minus
            : strings.sections.plus}
      </span>
      {pc && (
        <kbd className={styles.kbd} aria-hidden="true">
          {dir < 0 ? '⇧←' : '⇧→'}
        </kbd>
      )}
    </button>
  );
  return (
    <div className={cx(styles.transport, styles[variant], className)}>
      {stepButton(-1)}
      {!pc && (
        <button
          type="button"
          className={styles.play}
          aria-label={playing ? strings.mixer.pause : strings.mixer.play}
          disabled={!engine}
          onClick={() => engine?.toggle()}
        >
          <Icon name={playing ? 'pause' : 'play_arrow'} filled className={styles.playIcon} />
        </button>
      )}
      {stepButton(1)}
    </div>
  );
}

interface SectionDialogProps {
  mode: 'create' | 'edit';
  name: string;
  range: { start_s: number; end_s: number };
  saving?: boolean;
  /** Voltar (criar: o rascunho fica) ou Cancelar (editar). */
  onClose: () => void;
  onSave: (name: string) => void;
  onRemove?: () => void;
}

/**
 * O nome do trecho (R20): ao gravar o fim de um trecho novo ("Nome do trecho", com "Trecho N"
 * pronto para trocar; Voltar / Salvar trecho) e pelo lápis ("Editar trecho"; Cancelar / Salvar,
 * e Excluir trecho, que confirma na própria linha). No alto da tela, para o teclado não cobrir.
 */
export function SectionDialog({
  mode,
  name: initial,
  range,
  saving = false,
  onClose,
  onSave,
  onRemove,
}: SectionDialogProps) {
  const [name, setName] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const clean = name.trim();
  const creating = mode === 'create';
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!clean || saving) return;
    onSave(clean);
  };
  const sub = strings.sections.dialogSub(
    `${formatSectionTime(range.start_s)} – ${formatSectionTime(range.end_s)}`,
    formatSeconds(range.end_s - range.start_s),
  );

  return (
    <Dialog
      open
      placement="top"
      onClose={onClose}
      title={creating ? strings.sections.createTitle : strings.sections.editTitle}
      subtitle={sub}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {creating ? strings.sections.keepDraft : strings.sections.cancel}
          </Button>
          <Button
            variant="primary"
            framed
            className={styles.save}
            disabled={!clean || saving}
            onClick={() => {
              submit();
            }}
          >
            {creating ? strings.sections.saveNew : strings.sections.save}
          </Button>
        </>
      }
    >
      <form onSubmit={submit}>
        <TextField
          label={strings.sections.nameLabel}
          aside={strings.sections.nameCount(name.length, MAX_SECTION_NAME)}
          value={name}
          maxLength={MAX_SECTION_NAME}
          placeholder={strings.sections.namePlaceholder}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </form>
      {onRemove &&
        (confirming ? (
          <div className={styles.confirm} role="group" aria-label={strings.sections.remove}>
            <span className={styles.confirmText}>{strings.sections.confirmRemove(initial)}</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setConfirming(false);
              }}
            >
              {strings.sections.keep}
            </Button>
            <Button variant="destructive" size="sm" onClick={onRemove}>
              {strings.sections.confirm}
            </Button>
          </div>
        ) : (
          <Button
            variant="ghost"
            icon="delete"
            className={styles.remove}
            onClick={() => {
              setConfirming(true);
            }}
          >
            {strings.sections.remove}
          </Button>
        ))}
    </Dialog>
  );
}

/**
 * Os dois diálogos dos trechos, ligados à URL e ao editor. O do nome só existe com o fim do
 * rascunho gravado: fechá-lo por fora (back do Android) é o mesmo que Voltar, e ele some sozinho
 * quando o trecho é criado (ou ao abrir a URL sem rascunho, num reload).
 */
export function SectionDialogs({ editor }: { editor: SectionEditor }) {
  const { value, close } = useSectionDialogs();
  const { active, draft, keepDraft } = editor;
  const named =
    draft !== null && draft.end !== null ? { start: draft.start, end: draft.end } : null;

  // Só quando o rascunho muda (e na montagem): o diálogo do nome sem o fim gravado fecha.
  const latest = useRef({ value, close, named, keepDraft });
  useEffect(() => {
    latest.current = { value, close, named, keepDraft };
  });
  useEffect(() => {
    const now = latest.current;
    if (now.value === SECTION_CREATE && now.named === null) now.close();
  }, [draft]);
  // Só quando a URL muda: saiu do diálogo do nome com o fim gravado = Voltar.
  useEffect(() => {
    const now = latest.current;
    if (value !== SECTION_CREATE && now.named !== null) now.keepDraft();
  }, [value]);

  if (value === SECTION_CREATE && named) {
    return (
      <SectionDialog
        mode="create"
        name={editor.suggestedName()}
        range={{ start_s: named.start, end_s: named.end }}
        saving={editor.saving}
        onClose={close}
        onSave={editor.create}
      />
    );
  }
  if (value === SECTION_EDIT && active) {
    return (
      <SectionDialog
        key={active.id}
        mode="edit"
        name={active.name}
        range={active}
        onClose={close}
        onSave={(name) => {
          editor.rename(active.id, name);
          close();
        }}
        onRemove={() => {
          editor.remove(active.id);
          close();
        }}
      />
    );
  }
  return null;
}
