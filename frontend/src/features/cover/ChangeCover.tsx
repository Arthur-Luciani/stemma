import { useRef, useState, type ReactNode } from 'react';

import type { CoverOption, Session } from '../../api/types';
import { errorMessage } from '../../app/useErrorToast';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { LedCover } from '../../ui/LedCover';
import { LedPanel } from '../../ui/LedPanel';
import { Modal } from '../../ui/Modal';
import { useToast } from '../../ui/toastContext';
import { useIsDesktop } from '../../ui/useMediaQuery';
import styles from './ChangeCover.module.css';
import {
  useChooseCover,
  useCoverOptions,
  useCurrentPanel,
  useGeneratedCover,
  useUploadCover,
} from './hooks';
import { randomSeed } from './seed';

const HISTORY = 20;

type Selection =
  | { kind: 'current' }
  | { kind: 'auto' }
  | { kind: 'album' | 'frame'; option: CoverOption }
  | { kind: 'generated' }
  | { kind: 'upload' };

interface Preview {
  icon: string | null;
  panel: CoverOption['panel'] | null;
  name: string;
  note: string;
}

/**
 * Trocar capa (#81, ADR 0025): outras capas do álbum, quadros do vídeo, a capa gerada (com
 * Sortear de novo e ↶), imagem do aparelho e Voltar para a automática, com a prévia grande e o
 * ícone como fica na lista. Celular: tela cheia (como no painel); PC: diálogo de duas colunas.
 */
export function ChangeCover({ session, onClose }: { session: Session; onClose: () => void }) {
  const isDesktop = useIsDesktop();
  const toast = useToast();
  const options = useCoverOptions(session.id);
  const currentPanel = useCurrentPanel(session);
  const choose = useChooseCover(session.id);
  const upload = useUploadCover(session.id);
  const file = useRef<HTMLInputElement>(null);

  const manual = session.cover_manual;
  const [selection, setSelection] = useState<Selection>(() =>
    !manual
      ? { kind: 'auto' }
      : session.cover_source === 'generated'
        ? { kind: 'generated' }
        : { kind: 'current' },
  );
  const [seed, setSeed] = useState<number>(() =>
    session.cover_source === 'generated' && session.cover_seed ? session.cover_seed : randomSeed(),
  );
  const [history, setHistory] = useState<number[]>([]);
  const [uploaded, setUploaded] = useState<CoverOption | null>(null);

  const data = options.data;
  const canGenerate = data?.generated_available ?? false;
  const generated = useGeneratedCover(session.id, seed, canGenerate);

  const reroll = () => {
    setHistory((h) => [...h, seed].slice(-HISTORY));
    setSeed(randomSeed(seed));
    setSelection({ kind: 'generated' });
  };
  const undo = () => {
    const previous = history.at(-1);
    if (previous === undefined) return;
    setHistory((h) => h.slice(0, -1));
    setSeed(previous);
    setSelection({ kind: 'generated' });
  };
  const onFile = (picked: File | undefined) => {
    if (!picked) return;
    upload.mutate(picked, {
      onSuccess: (option) => {
        setUploaded(option);
        setSelection({ kind: 'upload' });
      },
    });
  };

  const autoSource = data?.auto_source ?? null;
  let preview: Preview;
  switch (selection.kind) {
    case 'auto':
      preview = data?.auto
        ? {
            icon: data.auto.icon,
            panel: data.auto.panel,
            name: strings.cover.autoNames[autoSource ?? ''] ?? data.auto.label,
            note: strings.cover.autoNotes[autoSource ?? ''] ?? '',
          }
        : { icon: null, panel: null, name: strings.cover.noCover, note: strings.cover.noCoverNote };
      break;
    case 'album':
      preview = {
        icon: selection.option.icon,
        panel: selection.option.panel,
        name: strings.cover.albumName(selection.option.label),
        note: strings.cover.albumNote,
      };
      break;
    case 'frame':
      preview = {
        icon: selection.option.icon,
        panel: selection.option.panel,
        name: strings.cover.frameName(selection.option.label),
        note: strings.cover.frameNote,
      };
      break;
    case 'generated':
      preview = {
        icon: generated.data?.icon ?? null,
        panel: generated.data?.panel ?? null,
        name: strings.cover.generatedName(generated.data?.label ?? `nº ${String(seed)}`),
        note: strings.cover.generatedNote,
      };
      break;
    case 'upload':
      preview = {
        icon: uploaded?.icon ?? null,
        panel: uploaded?.panel ?? null,
        name: strings.cover.device,
        note: strings.cover.uploadNote,
      };
      break;
    case 'current':
      preview = {
        icon: session.cover,
        panel: currentPanel.data ?? null,
        name: strings.cover.autoNames[session.cover_source ?? ''] ?? strings.cover.noCover,
        note: '',
      };
      break;
  }

  const keepAuto = selection.kind === 'auto' && !manual;
  const useDisabled =
    choose.isPending ||
    selection.kind === 'current' ||
    (selection.kind === 'auto' && !data?.auto) ||
    // Depois de "Sortear de novo", só depois de a prévia do nº novo chegar.
    (selection.kind === 'generated' && (!generated.data || generated.isPlaceholderData));
  const apply = () => {
    if (keepAuto) {
      onClose();
      return;
    }
    const choice =
      selection.kind === 'album' || selection.kind === 'frame'
        ? { choice: selection.kind, ref: selection.option.key.split(':')[1] }
        : selection.kind === 'generated'
          ? { choice: 'generated' as const, seed }
          : { choice: selection.kind === 'upload' ? ('upload' as const) : ('auto' as const) };
    choose.mutate(choice, {
      onSuccess: () => {
        toast.show({ tone: 'good', message: strings.cover.saved });
        onClose();
      },
    });
  };

  const isSelected = (kind: Selection['kind'], key?: string) =>
    selection.kind === kind &&
    (key === undefined || ('option' in selection && selection.option.key === key));

  const tile = (option: CoverOption, kind: 'album' | 'frame', name: string) => (
    <button
      key={option.key}
      type="button"
      className={styles.tile}
      aria-pressed={isSelected(kind, option.key)}
      aria-label={strings.cover.optionAria(name)}
      onClick={() => {
        setSelection({ kind, option });
      }}
    >
      <LedCover cover={option.icon} size={64} mode="color" />
      <span className={styles.tileLabel}>{option.label}</span>
    </button>
  );

  let sections: ReactNode;
  if (options.isPending) {
    sections = (
      <p className={styles.status} role="status">
        {strings.cover.loading}
      </p>
    );
  } else if (options.isError) {
    sections = (
      <p className={styles.error} role="alert">
        {errorMessage(options.error)}
      </p>
    );
  } else {
    sections = (
      <>
        {data && data.album.length > 0 && (
          <section className={styles.section}>
            <h2 className={styles.heading}>{strings.cover.album}</h2>
            <div className={styles.tiles}>
              {data.album.map((o) => tile(o, 'album', strings.cover.albumName(o.label)))}
            </div>
          </section>
        )}
        {data && data.frames.length > 0 && (
          <section className={styles.section}>
            <h2 className={styles.heading}>{strings.cover.frames}</h2>
            <div className={styles.tiles}>
              {data.frames.map((o) => tile(o, 'frame', strings.cover.frameName(o.label)))}
            </div>
          </section>
        )}
        <section className={styles.section}>
          <h2 className={styles.heading}>{strings.cover.generate}</h2>
          {canGenerate ? (
            <div className={styles.row}>
              <button
                type="button"
                className={styles.square}
                aria-pressed={isSelected('generated')}
                aria-label={strings.cover.useGenerated}
                onClick={() => {
                  setSelection({ kind: 'generated' });
                }}
              >
                <LedCover cover={generated.data?.icon ?? null} size={64} mode="color" />
              </button>
              <div className={styles.generate}>
                <p className={styles.note}>
                  <b className={styles.strong}>{generated.data?.label ?? `nº ${String(seed)}`}</b>
                  {' · '}
                  {strings.cover.generateBody}
                </p>
                <div className={styles.buttons}>
                  <Button
                    iconOnly
                    icon="undo"
                    label={strings.cover.undo}
                    disabled={history.length === 0}
                    onClick={undo}
                  />
                  <Button icon="casino" onClick={reroll}>
                    {strings.cover.reroll}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <p className={styles.note}>{strings.cover.generateUnavailable}</p>
          )}
        </section>
        <section className={styles.section}>
          <h2 className={styles.heading}>{strings.cover.device}</h2>
          <div className={styles.row}>
            {uploaded && (
              <button
                type="button"
                className={styles.square}
                aria-pressed={isSelected('upload')}
                aria-label={strings.cover.useUpload}
                onClick={() => {
                  setSelection({ kind: 'upload' });
                }}
              >
                <LedCover cover={uploaded.icon} size={64} mode="color" />
              </button>
            )}
            <Button
              disabled={upload.isPending}
              onClick={() => {
                file.current?.click();
              }}
            >
              {upload.isPending
                ? strings.cover.sending
                : uploaded
                  ? strings.cover.pickOther
                  : strings.cover.pickImage}
            </Button>
            <input
              ref={file}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className={styles.file}
              tabIndex={-1}
              aria-label={strings.cover.device}
              onChange={(event) => {
                onFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </div>
          {upload.isError && (
            <p className={styles.error} role="alert">
              {errorMessage(upload.error)}
            </p>
          )}
        </section>
        {data?.auto && selection.kind !== 'auto' && (
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              setSelection({ kind: 'auto' });
            }}
          >
            {strings.cover.backToAuto}
          </button>
        )}
      </>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      label={strings.cover.title}
      layerClassName={isDesktop ? styles.dialogLayer : styles.screenLayer}
      panelClassName={cx(styles.panel, isDesktop ? styles.dialog : styles.screen)}
      initialFocus="panel"
    >
      <header className={styles.header}>
        {!isDesktop && (
          <Button
            variant="ghost"
            iconOnly
            icon="chevron_left"
            label={strings.common.close}
            onClick={onClose}
          />
        )}
        <div className={styles.titles}>
          <h1 className={styles.title}>{strings.cover.title}</h1>
          <span className={styles.subtitle}>
            {session.title} · {session.artist}
          </span>
        </div>
      </header>
      <div className={styles.body}>
        <div className={styles.preview}>
          <div className={styles.big} key={`${selection.kind}:${preview.icon ?? ''}`}>
            {preview.icon ? (
              <LedPanel panel={preview.panel} cover={preview.icon} className={styles.bigPanel} />
            ) : (
              <LedCover cover={null} mode="color" className={styles.bigPanel} />
            )}
          </div>
          <div className={styles.inList}>
            <span className={styles.label}>{strings.cover.inList}</span>
            <LedCover cover={preview.icon} size={44} mode="color" />
            <span className={styles.name} aria-live="polite">
              {preview.name}
            </span>
            {preview.note && <span className={styles.note}>{preview.note}</span>}
          </div>
        </div>
        <div className={styles.options}>{sections}</div>
      </div>
      <footer className={styles.footer}>
        <Button variant="secondary" size="lg" onClick={onClose}>
          {strings.common.cancel}
        </Button>
        <Button
          variant="primary"
          size="lg"
          framed
          className={styles.use}
          disabled={useDisabled}
          onClick={apply}
        >
          {keepAuto ? strings.cover.keepAuto : strings.cover.use}
        </Button>
        {choose.isError && (
          <p className={styles.error} role="alert">
            {errorMessage(choose.error)}
          </p>
        )}
      </footer>
    </Modal>
  );
}
