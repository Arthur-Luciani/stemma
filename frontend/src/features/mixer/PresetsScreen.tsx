import { useEffect, useReducer, useRef, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';

import type { MixPreset, Session } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { errorMessage } from '../../app/useErrorToast';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { SkeletonList } from '../../ui/Skeleton';
import { useIsLandscape } from '../../ui/useMediaQuery';
import { usePlaybackState } from './hooks';
import l from './Landscape.module.css';
import { MixLanes, MixStrips } from './MixLane';
import { applyPreset, mixerReducer, type StemsMix } from './mixState';
import { PresetBars } from './PresetBars';
import {
  isOriginal,
  MAX_PRESET_NAME,
  MIXING_PICKS,
  NEUTRAL_STEMS,
  presetStemsFromMix,
} from './presets';
import { usePresetList, usePresetName, useSavePreset } from './presetsManager';
import { usePresetsNav } from './presetsNav';
import styles from './PresetsScreen.module.css';
import { CURRENT_MIX_PRESET, NEW_PRESET, PRESET_PARAM, type MixerViewProps } from './views';

type PresetsScreenProps = Pick<MixerViewProps, 'session' | 'engine' | 'mixer'>;

/**
 * Gerenciar presets no celular (`?view=presets`, painel "Telas · Impresso", ADR 0023): a lista
 * (Na Mixagem / Outros) e, com `&preset=<id|novo|atual>`, a tela de criar ou editar. Deitado
 * (#84), a lista fica na coluna em pé centralizada e o editor usa as faixas verticais.
 */
export function PresetsScreen({ session, engine, mixer }: PresetsScreenProps) {
  const [params] = useSearchParams();
  const editing = params.get(PRESET_PARAM);
  const list = usePresetList();
  const nav = usePresetsNav();

  if (editing === null) return <PresetList list={list} onBack={nav.closeList} onEdit={nav.edit} />;

  if (list.query.isPending) {
    return (
      <div className={styles.screen}>
        <SkeletonList rows={4} thumb={false} label={strings.app.loading} />
      </div>
    );
  }
  const preset =
    editing === NEW_PRESET || editing === CURRENT_MIX_PRESET
      ? null
      : (list.presets.find((p) => p.id === editing && !isOriginal(p)) ?? undefined);
  if (preset === undefined) {
    return (
      <div className={styles.screen}>
        <EmptyState
          title={strings.presets.notFound}
          action={<Button onClick={nav.closeEditor}>{strings.mixer.back}</Button>}
        />
      </div>
    );
  }
  const initial: StemsMix = preset
    ? applyPreset(preset)
    : editing === CURRENT_MIX_PRESET
      ? mixer.state.stems
      : NEUTRAL_STEMS;
  return (
    <PresetEditor
      key={editing}
      session={session}
      engine={engine}
      presets={list.presets}
      preset={preset}
      initial={initial}
      mixStems={mixer.state.stems}
      onClose={nav.closeEditor}
      onSaved={(message) => {
        list.setNotice(message);
        nav.savedToList();
      }}
    />
  );
}

/* ----------------------------------------------------------------- lista */

interface PresetListProps {
  list: ReturnType<typeof usePresetList>;
  onBack: () => void;
  onEdit: (preset: string) => void;
}

function PresetList({ list, onBack, onEdit }: PresetListProps) {
  const { original, picked, others, full, confirming } = list;
  const free = Math.max(MIXING_PICKS - picked.length, 0);

  const body = () => {
    if (list.query.isPending)
      return <SkeletonList rows={5} thumb={false} label={strings.app.loading} />;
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
    return (
      <>
        <div className={styles.sectionHead}>
          <h2 className={styles.label}>{strings.presets.pinned}</h2>
          <span className={styles.note}>
            {full ? strings.presets.full : strings.presets.free(free)}
          </span>
        </div>
        <ul className={styles.rows} aria-label={strings.presets.pinned}>
          {original && (
            <li className={styles.row}>
              <PresetBars preset={original} />
              <span className={styles.name}>{original.name}</span>
              <span className={styles.fixed}>{strings.presets.originalFixed}</span>
            </li>
          )}
          {picked.map((p) => (
            <li key={p.id} className={styles.row}>
              <PresetBars preset={p} />
              <span className={styles.name}>{p.name}</span>
              <IconButton
                icon="edit"
                label={strings.presets.edit(p.name)}
                onClick={() => {
                  onEdit(p.id);
                }}
              />
              <IconButton
                icon="arrow_downward"
                label={strings.presets.down(p.name)}
                onClick={() => {
                  list.down(p);
                }}
              />
            </li>
          ))}
          {Array.from({ length: free }, (_, i) => (
            <li key={`free-${String(i)}`} className={styles.row}>
              <span className={styles.freeMark} aria-hidden="true" />
              <span className={cx(styles.name, styles.freeName)}>{strings.presets.freeSlot}</span>
            </li>
          ))}
        </ul>

        <div className={cx(styles.sectionHead, styles.othersHead)}>
          <h2 className={styles.label}>{strings.presets.others}</h2>
        </div>
        {others.length === 0 ? (
          <p className={styles.empty}>{strings.presets.empty}</p>
        ) : (
          <ul className={styles.rows} aria-label={strings.presets.others}>
            {others.map((p) => (
              <OtherRow
                key={p.id}
                preset={p}
                full={full}
                confirming={confirming === p.id}
                busy={list.removing}
                onEdit={() => {
                  onEdit(p.id);
                }}
                onUp={() => {
                  list.up(p);
                }}
                onAskRemove={() => {
                  list.askRemove(p);
                }}
                onCancelRemove={list.cancelRemove}
                onRemove={() => {
                  list.remove(p);
                }}
              />
            ))}
          </ul>
        )}
      </>
    );
  };

  return (
    <div className={styles.screen}>
      <header className={styles.top}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.presets.back}
          onClick={onBack}
        />
        <h1 className={styles.title}>{strings.presets.title}</h1>
        <Button
          variant="primary"
          icon="add"
          onClick={() => {
            onEdit(NEW_PRESET);
          }}
        >
          {strings.presets.new}
        </Button>
      </header>
      <div className={styles.listBody}>
        {body()}
        <p className={styles.notice} role="status">
          {list.notice}
        </p>
      </div>
    </div>
  );
}

interface OtherRowProps {
  preset: MixPreset;
  full: boolean;
  confirming: boolean;
  busy: boolean;
  onEdit: () => void;
  onUp: () => void;
  onAskRemove: () => void;
  onCancelRemove: () => void;
  onRemove: () => void;
}

function OtherRow(props: OtherRowProps) {
  const { preset, full, confirming } = props;
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  if (confirming) {
    return (
      <li className={cx(styles.row, styles.confirm)}>
        <span className={styles.confirmText}>{strings.presets.removeAsk(preset.name)}</span>
        <button
          ref={cancelRef}
          type="button"
          className={styles.textButton}
          onClick={props.onCancelRemove}
        >
          {strings.presets.cancel}
        </button>
        <button
          type="button"
          className={cx(styles.textButton, styles.danger)}
          disabled={props.busy}
          onClick={props.onRemove}
        >
          {strings.presets.confirmRemove}
        </button>
      </li>
    );
  }
  return (
    <li className={styles.row}>
      <PresetBars preset={preset} />
      <span className={styles.name}>{preset.name}</span>
      <IconButton icon="edit" label={strings.presets.edit(preset.name)} onClick={props.onEdit} />
      <IconButton
        icon="arrow_upward"
        label={full ? strings.presets.upFull : strings.presets.up(preset.name)}
        disabled={full}
        onClick={props.onUp}
      />
      <IconButton
        icon="delete"
        label={strings.presets.remove(preset.name)}
        onClick={props.onAskRemove}
      />
    </li>
  );
}

interface IconButtonProps {
  icon: string;
  label: string;
  onClick: () => void;
  /** Apagado mas focável (`aria-disabled`): o rótulo explica por quê. */
  disabled?: boolean;
}

function IconButton({ icon, label, onClick, disabled }: IconButtonProps) {
  return (
    <button
      type="button"
      className={styles.iconButton}
      aria-label={label}
      title={label}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onClick();
      }}
    >
      <Icon name={icon} size={20} />
    </button>
  );
}

/* ---------------------------------------------------------------- editor */

interface PresetEditorProps {
  session: Session;
  engine: AudioEngine | null;
  presets: readonly MixPreset[];
  /** O preset em edição, ou `null` para um novo. */
  preset: MixPreset | null;
  initial: StemsMix;
  /** O mix do mixer: volta para o áudio ao sair do editor. */
  mixStems: StemsMix;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const FORM_ID = 'preset-editor-form';

function PresetEditor(props: PresetEditorProps) {
  const { session, engine, presets, preset, initial, mixStems, onClose, onSaved } = props;
  const [draft, dispatch] = useReducer(mixerReducer, { stems: initial });
  const { name, setName, trimmed, error, valid } = usePresetName(
    presets,
    preset?.name ?? '',
    preset?.id,
  );
  const { save, pending, error: failure } = useSavePreset();
  const playback = usePlaybackState(engine);
  const playing = playback === 'playing' || playback === 'buffering';
  const landscape = useIsLandscape();

  // O rascunho toca ao vivo; ao sair, o áudio volta ao mix do mixer (que não muda aqui).
  const mixRef = useRef(mixStems);
  useEffect(() => {
    mixRef.current = mixStems;
  }, [mixStems]);
  useEffect(() => {
    engine?.setMix(draft.stems);
  }, [engine, draft.stems]);
  useEffect(
    () => () => {
      engine?.setMix(mixRef.current);
    },
    [engine],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || pending) return;
    save(preset?.id ?? null, { name: trimmed, stems: presetStemsFromMix(draft.stems) }, (saved) => {
      onSaved(
        preset ? strings.mixer.preset.updated(saved.name) : strings.mixer.preset.saved(saved.name),
      );
    });
  };

  const header = (
    <header className={cx(styles.top, landscape && styles.lTop)}>
      <Button
        variant="ghost"
        icon="close"
        iconOnly
        label={strings.presets.closeEditor}
        onClick={onClose}
      />
      <h1 className={cx(styles.title, styles.editTitle)}>
        {preset ? strings.presets.editTitle : strings.presets.newTitle}
      </h1>
    </header>
  );
  const nameField = (
    <>
      <label className={styles.field}>
        <span className={styles.fieldHead}>
          {strings.presets.name}
          <span className={cx(styles.counter, name.trim().length > MAX_PRESET_NAME && styles.over)}>
            {strings.presets.counter(name.trim().length, MAX_PRESET_NAME)}
          </span>
        </span>
        <input
          className={styles.input}
          value={name}
          placeholder={strings.presets.namePlaceholder}
          autoComplete="off"
          aria-invalid={error !== null}
          aria-describedby="preset-name-error"
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </label>
      <p id="preset-name-error" className={styles.error} role={error ? 'alert' : undefined}>
        {error ?? (failure ? errorMessage(failure) : '')}
      </p>
    </>
  );
  const foot = (
    <footer className={cx(styles.editFoot, landscape && styles.lFoot)}>
      <button
        type="button"
        className={styles.listen}
        aria-label={
          playing ? strings.presets.listenPause : strings.presets.listenPlay(session.title)
        }
        disabled={!engine}
        onClick={() => engine?.toggle()}
      >
        <Icon name={playing ? 'pause' : 'play_arrow'} size={20} filled />
        <span className={styles.listenText}>
          <span className={styles.listenLabel}>{strings.presets.listen}</span>
          <span className={styles.listenSong}>{strings.presets.listenWith(session.title)}</span>
        </span>
      </button>
      <Button
        type="submit"
        form={FORM_ID}
        variant="primary"
        size="lg"
        block
        framed={valid}
        className={styles.saveButton}
        disabled={!valid || pending}
      >
        {preset ? strings.presets.saveEdit : strings.presets.saveNew}
      </Button>
    </footer>
  );

  // Deitado (#84): as 4 faixas verticais da Mixagem à esquerda; o nome, Ouvir e Salvar à
  // direita. O rascunho (nome e faixas) fica acima dos dois layouts: girar não o perde.
  if (landscape) {
    return (
      <div className={cx(l.screen, l.row, styles.lScreen)} data-layout="wide">
        <MixStrips className={styles.lStrips} stems={draft.stems} dispatch={dispatch} />
        <div className={styles.lSide}>
          {header}
          <form id={FORM_ID} className={styles.lForm} onSubmit={submit} noValidate>
            {nameField}
          </form>
          {foot}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.screen}>
      {header}
      <form id={FORM_ID} className={styles.editBody} onSubmit={submit} noValidate>
        {nameField}
        <MixLanes stems={draft.stems} dispatch={dispatch} />
      </form>
      {foot}
    </div>
  );
}
