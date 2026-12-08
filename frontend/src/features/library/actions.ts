import type { Session } from '../../api/types';
import { errorMessage } from '../../app/useErrorToast';
import { sessionPath } from '../../lib/session';
import { strings } from '../../strings';
import type { MenuItem } from '../../ui/Menu';
import { useToast } from '../../ui/toastContext';
import { useShowStorage } from '../cloud/storage';
import { usePatchSession, useReprocessSession } from '../session/hooks';

export type SessionAct = 'menu' | 'edit' | 'cover' | 'setlists' | 'delete';

export function canReprocess(session: Session): boolean {
  return session.state === 'ready' || session.state === 'failed';
}

/** Trocar capa só sem job andando (ADR 0025): pronta ou falhou. */
export const canChangeCover = canReprocess;

export function useReprocessWithToast() {
  const reprocess = useReprocessSession();
  const toast = useToast();
  return {
    isPending: reprocess.isPending,
    /** `after` roda quando a chamada termina (dá certo ou não). */
    run: (session: Session, after?: () => void) => {
      reprocess.mutate(session.id, {
        onSettled: after,
        onSuccess: () => {
          toast.show({
            tone: 'good',
            message: strings.library.reprocessed(session.code),
            action: { label: strings.identity.follow, to: sessionPath(session.id) },
          });
        },
      });
    },
  };
}

/** Itens do menu ⋯ (desktop: Menu; celular: o mesmo conteúdo num BottomSheet). */
export function useMenuItems(
  session: Session,
  open: (act: SessionAct, session: Session) => void,
  /** Ações que não abrem outro overlay (Reprocessar) fecham o sheet do celular. */
  onDone?: () => void,
): MenuItem[] {
  const reprocess = useReprocessWithToast();
  const patch = usePatchSession();
  const showStorage = useShowStorage();
  const toast = useToast();
  const items: MenuItem[] = [
    {
      label: strings.setlists.addTo,
      icon: 'playlist_add',
      onSelect: () => {
        open('setlists', session);
      },
    },
    {
      label: strings.library.actions.edit,
      icon: 'edit',
      onSelect: () => {
        open('edit', session);
      },
    },
  ];
  // "Manter no PC" (#175): a música não é liberada pelo orçamento; fixar baixa a que está na nuvem.
  if (showStorage && session.state === 'ready')
    items.push({
      label: session.pinned ? strings.library.actions.unpin : strings.library.actions.pin,
      icon: session.pinned ? 'keep_off' : 'keep',
      onSelect: () => {
        patch.mutate(
          { id: session.id, patch: { pinned: !session.pinned } },
          {
            onSuccess: () => {
              toast.show({
                tone: 'good',
                message: session.pinned
                  ? strings.library.unpinned(session.title)
                  : strings.library.pinned(session.title),
              });
            },
            onError: (error) => {
              toast.show({ tone: 'bad', message: errorMessage(error) });
            },
            onSettled: onDone,
          },
        );
      },
    });
  if (canChangeCover(session))
    items.push({
      label: strings.library.actions.cover,
      icon: 'image',
      onSelect: () => {
        open('cover', session);
      },
    });
  if (canReprocess(session))
    items.push({
      label: strings.library.actions.reprocess,
      icon: 'refresh',
      onSelect: () => {
        // Fecha o sheet só no fim: desmontado antes, o toast de sucesso não apareceria.
        reprocess.run(session, onDone);
      },
    });
  items.push({
    label: strings.library.actions.delete,
    icon: 'delete',
    destructive: true,
    onSelect: () => {
      open('delete', session);
    },
  });
  return items;
}
