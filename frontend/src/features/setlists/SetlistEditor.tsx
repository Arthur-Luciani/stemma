import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import type { Session, Setlist } from '../../api/types';
import { useUrlParam } from '../../app/useUrlParam';
import { errorMessage } from '../../app/useErrorToast';
import { formatDuration } from '../../lib/format';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { ErrorState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Modal } from '../../ui/Modal';
import { Switch } from '../../ui/Switch';
import { SkeletonList } from '../../ui/Skeleton';
import { useToast } from '../../ui/toastContext';
import { useShowStorage } from '../cloud/storage';
import { useSession } from '../session/hooks';
import { SessionCover } from '../session/SessionCover';
import { useDeleteSetlist, useSaveSetlist, useSetlist, useSetlistKeepLocal } from './hooks';
import { moveItem, totalDuration } from './reorder';
import { SongPicker } from './SongPicker';
import styles from './SetlistEditor.module.css';

/** Nome do repertório no editor (o painel do PC usa 40; o servidor confere o mesmo). */
export const MAX_SETLIST_NAME = 40;

interface EditorProps {
  /** `null`: novo repertório. */
  setlistId: string | null;
  /** Novo repertório já com esta música (o "Novo repertório" do "Adicionar a repertório"). */
  seedSessionId?: string;
  desktop: boolean;
  onClose: () => void;
  onSaved: (setlist: Setlist, created: boolean) => void;
  onDeleted: (id: string) => void;
}

/**
 * Editor de repertório (#77, painel): nome, as músicas na ordem do show (arrastar pela alça, ↑ ↓
 * no PC, setas do teclado na alça, ×) e "Adicionar músicas". Nada vai ao servidor até o Salvar.
 * No celular é uma tela cheia; no PC, um painel de 560px que entra pela direita.
 */
export function SetlistEditor(props: EditorProps) {
  const { setlistId, seedSessionId, desktop, onClose } = props;
  const detail = useSetlist(setlistId);
  const seed = useSession(seedSessionId ?? '', setlistId === null && !!seedSessionId);
  const title = setlistId === null ? strings.setlists.newTitle : strings.setlists.editTitle;
  // "Adicionar músicas" do celular cobre o editor e fica na URL: o back fecha só ele.
  const [pickerParam, openPicker, closePicker] = useUrlParam('musicas');
  const pickerOpen = !desktop && pickerParam !== null;

  // Uma moldura só, do carregando ao formulário: o painel não remonta (nem repete a entrada).
  let content;
  // `isFetchedAfterMount`: o formulário só nasce da versão buscada agora (refetchOnMount), não
  // de um cache velho; depois disso, um refetch em segundo plano não o desmonta.
  const loading =
    (setlistId !== null && !detail.isError && !detail.isFetchedAfterMount) || seed.isLoading;
  if (loading) {
    content = (
      <div className={styles.body}>
        <SkeletonList rows={5} thumb label={strings.app.loading} />
      </div>
    );
  } else if (setlistId !== null && detail.isError) {
    content = (
      <div className={styles.body}>
        <ErrorState
          title={strings.errors.loadFailed}
          body={errorMessage(detail.error)}
          action={
            <Button variant="secondary" onClick={onClose}>
              {strings.common.close}
            </Button>
          }
        />
      </div>
    );
  } else {
    content = (
      <EditorForm
        {...props}
        initialName={detail.data?.name ?? ''}
        initialKeepLocal={detail.data?.keep_local ?? false}
        initialSessions={detail.data?.sessions ?? (seed.data ? [seed.data] : [])}
        pickerOpen={pickerOpen}
        openPicker={() => {
          openPicker('1');
        }}
        closePicker={closePicker}
      />
    );
  }
  return (
    <EditorShell
      desktop={desktop}
      title={title}
      // Esc com o "Adicionar músicas" aberto fecha só ele.
      onClose={pickerOpen ? closePicker : onClose}
    >
      {content}
    </EditorShell>
  );
}

function EditorShell({
  desktop,
  title,
  onClose,
  children,
}: {
  desktop: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal
      open
      onClose={onClose}
      label={title}
      initialFocus="panel"
      layerClassName={cx(styles.layer, desktop && styles.layerDesktop)}
      panelClassName={cx(styles.panel, desktop ? styles.side : styles.full)}
    >
      <div className={styles.head}>
        {!desktop && (
          <button
            type="button"
            className={styles.close}
            aria-label={strings.setlists.close}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        )}
        <h1 className={styles.title}>{title}</h1>
        {desktop && (
          <button
            type="button"
            className={styles.close}
            aria-label={strings.common.close}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      {children}
    </Modal>
  );
}

function EditorForm({
  setlistId,
  desktop,
  onClose,
  onSaved,
  onDeleted,
  initialName,
  initialKeepLocal,
  initialSessions,
  pickerOpen,
  openPicker,
  closePicker,
}: EditorProps & {
  initialName: string;
  initialKeepLocal: boolean;
  initialSessions: Session[];
  pickerOpen: boolean;
  openPicker: () => void;
  closePicker: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [items, setItems] = useState<Session[]>(initialSessions);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [keepLocal, setKeepLocal] = useState(initialKeepLocal);
  const keep = useSetlistKeepLocal();
  const showStorage = useShowStorage();
  const save = useSaveSetlist();
  const remove = useDeleteSetlist();
  const toast = useToast();
  const trimmed = name.trim();
  const valid = trimmed.length > 0 && trimmed.length <= MAX_SETLIST_NAME;
  const busy = save.isPending || remove.isPending;

  const toggle = (session: Session) => {
    setItems((current) =>
      current.some((s) => s.id === session.id)
        ? current.filter((s) => s.id !== session.id)
        : [...current, session],
    );
  };
  const move = (from: number, to: number) => {
    setItems((current) => moveItem(current, from, to));
  };

  const onSave = () => {
    if (!valid || busy) return;
    save.mutate(
      { id: setlistId, body: { name: trimmed, session_ids: items.map((s) => s.id) } },
      {
        onSuccess: (saved) => {
          toast.show({ tone: 'good', message: strings.setlists.saved(saved.name) });
          onSaved(saved, setlistId === null);
        },
      },
    );
  };

  const onDelete = () => {
    if (setlistId === null || busy) return;
    remove.mutate(setlistId, {
      onSuccess: () => {
        toast.show({ tone: 'good', message: strings.setlists.deleted(initialName) });
        onDeleted(setlistId);
      },
    });
  };

  const picker = (
    <SongPicker
      chosen={items}
      onToggle={toggle}
      desktop={desktop}
      onDone={desktop ? undefined : closePicker}
    />
  );

  return (
    <>
      <div className={styles.body}>
        <label className={styles.nameField}>
          <span className={styles.nameLabel}>
            {strings.setlists.name}
            <span className={styles.nameCount}>
              {strings.setlists.nameCount(name.length, MAX_SETLIST_NAME)}
            </span>
          </span>
          <input
            className={styles.nameInput}
            value={name}
            maxLength={MAX_SETLIST_NAME}
            placeholder={strings.setlists.namePlaceholder}
            data-autofocus={setlistId === null ? true : undefined}
            onChange={(event) => {
              setName(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSave();
            }}
          />
        </label>

        <div className={styles.listHead}>
          <span className={styles.listLabel}>
            {desktop
              ? strings.setlists.showOrder(items.length)
              : strings.setlists.inShowOrder(items.length)}
            {desktop && items.length > 0 && (
              <span className={styles.total}>
                {' · '}
                {strings.setlists.totalDuration(formatDuration(totalDuration(items)))}
              </span>
            )}
          </span>
          {!desktop && (
            <Button variant="secondary" size="sm" icon="add" onClick={openPicker}>
              {strings.setlists.addSongs}
            </Button>
          )}
        </div>

        <OrderList items={items} desktop={desktop} onMove={move} onRemove={toggle} />

        {setlistId !== null && showStorage && (
          <div className={styles.keepLocal}>
            <div className={styles.keepLocalText}>
              <span className={styles.keepLocalLabel}>{strings.setlists.keepLocal}</span>
              <span className={styles.keepLocalHint}>{strings.setlists.keepLocalHint}</span>
            </div>
            <Switch
              checked={keepLocal}
              label={strings.setlists.keepLocal}
              disabled={keep.isPending}
              onChange={(next) => {
                keep.mutate(
                  { id: setlistId, keepLocal: next },
                  {
                    onSuccess: () => {
                      setKeepLocal(next);
                      toast.show({
                        tone: 'good',
                        message: next
                          ? strings.setlists.keepLocalOn
                          : strings.setlists.keepLocalOff,
                      });
                    },
                  },
                );
              }}
            />
          </div>
        )}

        {desktop && (
          <section className={styles.pickerInline} aria-label={strings.setlists.addSongs}>
            <h2 className={styles.pickerTitle}>{strings.setlists.addSongs}</h2>
            {picker}
          </section>
        )}
      </div>

      <div className={styles.foot}>
        {confirmDelete ? (
          <div className={styles.confirm} role="alert">
            <span className={styles.confirmText}>{strings.setlists.deleteAsk(initialName)}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setConfirmDelete(false);
              }}
            >
              {strings.common.cancel}
            </Button>
            <Button variant="danger" size="sm" disabled={busy} onClick={onDelete}>
              {strings.setlists.deleteConfirm}
            </Button>
          </div>
        ) : (
          <>
            {setlistId !== null && (
              <Button
                variant="ghost"
                size="sm"
                className={styles.delete}
                onClick={() => {
                  setConfirmDelete(true);
                }}
              >
                {strings.setlists.delete}
              </Button>
            )}
            <span className={styles.spacer} />
            {desktop && (
              <Button variant="secondary" onClick={onClose}>
                {strings.common.cancel}
              </Button>
            )}
            <Button variant="primary" framed disabled={!valid || busy} onClick={onSave}>
              {strings.common.save}
            </Button>
          </>
        )}
      </div>

      {pickerOpen && (
        <section className={styles.pickerSheet} aria-label={strings.setlists.addSongs}>
          <span className={styles.handle} aria-hidden="true" />
          <h2 className={styles.pickerTitle}>{strings.setlists.addSongs}</h2>
          {picker}
        </section>
      )}
    </>
  );
}

/** Altura da linha da ordem do show (painel: 56px): arrastar meia linha troca de lugar. */
const ROW_HEIGHT = 56;

function OrderList({
  items,
  desktop,
  onMove,
  onRemove,
}: {
  items: Session[];
  desktop: boolean;
  onMove: (from: number, to: number) => void;
  onRemove: (session: Session) => void;
}) {
  // `index`: onde a linha arrastada está agora. Só o arrasto muda a ordem enquanto ele dura, então
  // o próprio arrasto sabe a posição, mesmo com dois `pointermove` antes do próximo render.
  const drag = useRef<{ index: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  if (items.length === 0) return <p className={styles.empty}>{strings.setlists.empty}</p>;

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>, id: string, index: number) => {
    drag.current = { index, y: event.clientY };
    setDragging(id);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Sem captura (ex.: testes): o arrasto segue pelos eventos do próprio botão.
    }
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (!current) return;
    const from = current.index;
    const dy = event.clientY - current.y;
    const steps = Math.trunc(dy / ROW_HEIGHT + (dy > 0 ? 0.5 : -0.5));
    if (steps === 0) return;
    const to = Math.max(0, Math.min(items.length - 1, from + steps));
    if (to === from) return;
    onMove(from, to);
    current.index = to;
    current.y += (to - from) * ROW_HEIGHT;
  };
  const onPointerUp = () => {
    drag.current = null;
    setDragging(null);
  };
  const onHandleKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowUp' && index > 0) {
      event.preventDefault();
      onMove(index, index - 1);
    } else if (event.key === 'ArrowDown' && index < items.length - 1) {
      event.preventDefault();
      onMove(index, index + 1);
    }
  };

  return (
    <ol className={styles.order}>
      {items.map((session, index) => (
        <li key={session.id} className={cx(styles.row, dragging === session.id && styles.dragging)}>
          <span className={styles.n}>{index + 1}</span>
          <SessionCover session={session} size={36} />
          <span className={styles.song}>
            <span className={styles.songTitle}>{session.title}</span>
            <span className={styles.songArtist}>{session.artist}</span>
          </span>
          {desktop && (
            <>
              <button
                type="button"
                className={styles.iconButton}
                aria-label={strings.setlists.moveUp(session.title)}
                disabled={index === 0}
                onClick={() => {
                  onMove(index, index - 1);
                }}
              >
                <Icon name="arrow_upward" size={20} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label={strings.setlists.moveDown(session.title)}
                disabled={index === items.length - 1}
                onClick={() => {
                  onMove(index, index + 1);
                }}
              >
                <Icon name="arrow_downward" size={20} />
              </button>
            </>
          )}
          <button
            type="button"
            className={styles.iconButton}
            aria-label={strings.setlists.remove(session.title)}
            onClick={() => {
              onRemove(session);
            }}
          >
            <Icon name="close" size={20} />
          </button>
          <button
            type="button"
            className={cx(styles.iconButton, styles.grip)}
            aria-label={strings.setlists.drag(session.title, index + 1)}
            onPointerDown={(event) => {
              onPointerDown(event, session.id, index);
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={(event) => {
              onHandleKey(event, index);
            }}
          >
            <Icon name="drag_handle" size={20} />
          </button>
        </li>
      ))}
    </ol>
  );
}
