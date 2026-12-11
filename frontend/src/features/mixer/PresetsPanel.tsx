import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';

import type { ClickMix, MixPreset } from '../../api/types';
import { STEMS, stemColorVar } from '../../audio/stems';
import { errorMessage } from '../../app/useErrorToast';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { ErrorState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { SkeletonList } from '../../ui/Skeleton';
import {
  applyPreset,
  DEFAULT_CLICK,
  presetClick,
  type MixerAction,
  type StemsMix,
} from './mixState';
import {
  isOriginal,
  MAX_PRESET_NAME,
  NEUTRAL_STEMS,
  presetStemsFromMix,
  SIMPLE_PRESET_SLOTS,
} from './presets';
import { usePresetList, usePresetName, useSavePreset } from './presetsManager';
import { usePresetsNav } from './presetsNav';
import styles from './PresetsPanel.module.css';
import { CURRENT_MIX_PRESET, NEW_PRESET, PRESET_PARAM, stemLabel } from './views';

interface PresetsPanelProps {
  stems: StemsMix;
  /** O clique do mix: o preset guarda o volume e o mudo dele (#214). */
  click: ClickMix;
  dispatch: (action: MixerAction) => void;
  /** Segura o save do mix enquanto as faixas são o rascunho do editor (`useMixer`). */
  hold: (on: boolean) => void;
  className?: string;
}

/**
 * Presets no PC (`?painel=presets`, painel "PC · Impresso", ADR 0023): ocupa a coluna dos
 * Trechos. Na Mixagem · N de 3 e Outros; criar e editar usam as próprias faixas do mixer como
 * editor (o painel só pede o nome), e a música segue tocando.
 */
export function PresetsPanel({ stems, click, dispatch, hold, className }: PresetsPanelProps) {
  const [params] = useSearchParams();
  const editing = params.get(PRESET_PARAM);
  const list = usePresetList();
  const nav = usePresetsNav('panel');
  const preset =
    editing === null || editing === NEW_PRESET || editing === CURRENT_MIX_PRESET
      ? null
      : (list.presets.find((p) => p.id === editing && !isOriginal(p)) ?? undefined);

  return (
    <aside className={cx(styles.panel, className)} aria-label={strings.presets.title}>
      <div className={styles.head}>
        <h2 className={styles.title}>{strings.presets.title}</h2>
        <button
          type="button"
          className={styles.back}
          aria-label={strings.presets.backSectionsLabel}
          onClick={nav.closeList}
        >
          ‹ {strings.presets.backSections}
        </button>
      </div>
      {editing === null ? (
        <PanelList list={list} onEdit={nav.edit} />
      ) : list.query.isPending ? (
        <SkeletonList rows={3} thumb={false} label={strings.app.loading} />
      ) : preset === undefined ? (
        <p className={styles.note}>{strings.presets.notFound}</p>
      ) : (
        <PanelEditor
          key={editing}
          presets={list.presets}
          preset={preset}
          from={
            editing === CURRENT_MIX_PRESET
              ? null
              : preset
                ? { stems: applyPreset(preset), click: presetClick(preset) }
                : { stems: NEUTRAL_STEMS, click: DEFAULT_CLICK }
          }
          stems={stems}
          click={click}
          dispatch={dispatch}
          hold={hold}
          onClose={nav.closeEditor}
          onSaved={(message) => {
            list.setNotice(message);
            nav.savedToList();
          }}
        />
      )}
    </aside>
  );
}

function PanelList({
  list,
  onEdit,
}: {
  list: ReturnType<typeof usePresetList>;
  onEdit: (preset: string) => void;
}) {
  const { original, picked, others, full, confirming } = list;
  if (list.query.isPending)
    return <SkeletonList rows={4} thumb={false} label={strings.app.loading} />;
  if (list.query.isError) {
    return (
      <ErrorState
        title={strings.presets.loadFailed}
        action={
          <Button
            onClick={() => {
              void list.query.refetch();
            }}
          >
            {strings.common.retry}
          </Button>
        }
      />
    );
  }
  const pinned = [...(original ? [original] : []), ...picked];
  return (
    <>
      <h3 className={styles.label}>
        {strings.presets.pinnedCount(pinned.length, SIMPLE_PRESET_SLOTS)}
      </h3>
      <ul className={styles.rows} aria-label={strings.presets.pinned}>
        {pinned.map((p, i) => (
          <li key={p.id} className={styles.row}>
            <span className={styles.num} aria-hidden="true">
              {i + 1}
            </span>
            <span className={styles.name}>{p.name}</span>
            {isOriginal(p) ? (
              <span className={styles.fixed}>{strings.presets.originalFixedShort}</span>
            ) : (
              <>
                <SmallButton
                  icon="edit"
                  label={strings.presets.edit(p.name)}
                  onClick={() => {
                    onEdit(p.id);
                  }}
                />
                <SmallButton
                  icon="arrow_downward"
                  label={strings.presets.down(p.name)}
                  onClick={() => {
                    list.down(p);
                  }}
                />
              </>
            )}
          </li>
        ))}
      </ul>

      <h3 className={cx(styles.label, styles.othersLabel)}>
        {strings.presets.othersCount(others.length)}
      </h3>
      <ul className={cx(styles.rows, styles.others)} aria-label={strings.presets.others}>
        {others.map((p) =>
          confirming === p.id ? (
            <ConfirmRow key={p.id} preset={p} list={list} />
          ) : (
            <li key={p.id} className={styles.row}>
              <span className={styles.name}>{p.name}</span>
              <SmallButton
                icon="edit"
                label={strings.presets.edit(p.name)}
                onClick={() => {
                  onEdit(p.id);
                }}
              />
              <SmallButton
                icon="arrow_upward"
                label={full ? strings.presets.upFull : strings.presets.up(p.name)}
                disabled={full}
                onClick={() => {
                  list.up(p);
                }}
              />
              <SmallButton
                icon="delete"
                label={strings.presets.remove(p.name)}
                onClick={() => {
                  list.askRemove(p);
                }}
              />
            </li>
          ),
        )}
      </ul>
      {full && others.length > 0 && <p className={styles.note}>{strings.presets.fullNote}</p>}
      <button
        type="button"
        className={styles.newButton}
        onClick={() => {
          onEdit(NEW_PRESET);
        }}
      >
        {strings.presets.newPc}
      </button>
      <p className={styles.note} role="status">
        {list.notice}
      </p>
    </>
  );
}

function ConfirmRow({
  preset,
  list,
}: {
  preset: MixPreset;
  list: ReturnType<typeof usePresetList>;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus();
  }, []);
  return (
    <li className={styles.row}>
      <span className={cx(styles.name, styles.ask)}>{strings.presets.removeAsk(preset.name)}</span>
      <button ref={keep} type="button" className={styles.textButton} onClick={list.cancelRemove}>
        {strings.presets.keep}
      </button>
      <button
        type="button"
        className={cx(styles.textButton, styles.danger)}
        disabled={list.removing}
        onClick={() => {
          list.remove(preset);
        }}
      >
        {strings.presets.confirmRemove}
      </button>
    </li>
  );
}

function SmallButton({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={styles.small}
      aria-label={label}
      title={label}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onClick();
      }}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

interface PanelEditorProps {
  presets: readonly MixPreset[];
  preset: MixPreset | null;
  /** O mix que as faixas recebem ao abrir (`null` = fica o que está tocando). */
  from: { stems: StemsMix; click: ClickMix } | null;
  stems: StemsMix;
  click: ClickMix;
  dispatch: (action: MixerAction) => void;
  hold: (on: boolean) => void;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const FORM_ID = 'preset-panel-form';

/**
 * As faixas do mixer são o editor: ao abrir, elas recebem o preset (ou o Original, num novo);
 * Salvar grava o que está nelas, e sair sem salvar devolve o mix de antes. Enquanto o editor
 * está aberto, o mix da música não é salvo: o rascunho nunca vira o mix salvo.
 */
function PanelEditor(props: PanelEditorProps) {
  const { presets, preset, from, stems, click, dispatch, hold, onClose, onSaved } = props;
  const { name, setName, trimmed, error, valid } = usePresetName(
    presets,
    preset?.name ?? '',
    preset?.id,
  );
  const { save, pending, error: failure } = useSavePreset();
  const [before] = useState({ stems, click });
  const saved = useRef(false);

  useEffect(() => {
    hold(true);
    if (from) dispatch({ type: 'stems', stems: from.stems, click: from.click });
    return () => {
      if (!saved.current) dispatch({ type: 'stems', stems: before.stems, click: before.click });
      // Solta o save: cancelado, o mix volta ao de antes; salvo, a música fica com o preset.
      hold(false);
    };
    // Só ao abrir e ao sair do editor (a chave do componente muda a cada preset).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || pending) return;
    const body = { name: trimmed, stems: presetStemsFromMix(stems), click };
    save(preset?.id ?? null, body, (result) => {
      saved.current = true;
      onSaved(
        preset
          ? strings.mixer.preset.updated(result.name)
          : strings.mixer.preset.saved(result.name),
      );
    });
  };
  const anySolo = STEMS.some((s) => stems[s].solo);
  const count = name.trim().length;

  return (
    <form id={FORM_ID} className={styles.editor} onSubmit={submit} noValidate>
      <h3 className={styles.editTitle}>
        {preset ? strings.presets.editingPc(preset.name) : strings.presets.newTitle}
      </h3>
      <label className={styles.field}>
        <span className={styles.fieldHead}>
          <span>{strings.presets.name}</span>
          <span className={cx(styles.counter, count > MAX_PRESET_NAME && styles.over)}>
            {strings.presets.counterPc(count, MAX_PRESET_NAME)}
          </span>
        </span>
        <input
          className={styles.input}
          value={name}
          placeholder={strings.presets.namePlaceholderPc}
          autoComplete="off"
          aria-invalid={error !== null}
          aria-describedby="preset-panel-error"
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </label>
      <p id="preset-panel-error" className={styles.error} role={error ? 'alert' : undefined}>
        {error ?? (failure ? errorMessage(failure) : '')}
      </p>
      <div className={styles.tracks}>
        <span className={styles.tracksTitle}>{strings.presets.tracksTitle}</span>
        <span className={styles.tracksBody}>{strings.presets.tracksBody}</span>
        <div className={styles.summary}>
          {STEMS.map((s) => {
            const { volume, mute, solo } = stems[s];
            const value = mute ? 'M' : solo ? 'S' : `${String(volume)}%`;
            return (
              <span
                key={s}
                className={cx(
                  styles.chip,
                  mute && styles.chipMute,
                  solo && styles.chipSolo,
                  anySolo && !solo && !mute && styles.chipQuiet,
                )}
                style={{ '--stem': stemColorVar(s) } as never}
              >
                {strings.presets.summary(stemLabel(s), value)}
              </span>
            );
          })}
        </div>
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onClose}>
          {strings.presets.cancel}
        </Button>
        <Button
          type="submit"
          variant="primary"
          framed={valid}
          block
          className={styles.save}
          disabled={!valid || pending}
        >
          {strings.presets.savePc}
        </Button>
      </div>
    </form>
  );
}
