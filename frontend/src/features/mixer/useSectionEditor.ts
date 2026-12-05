import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { createSection, deleteSection, updateSection } from '../../api/endpoints';
import type { Section, SectionUpdate } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { useErrorToast } from '../../app/useErrorToast';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import {
  draftRange,
  draftStart,
  formatSeconds,
  formatSectionTime,
  loopTarget,
  moveEdge,
  nextSectionIndex,
  nextSectionNumber,
  sortSections,
  tapAction,
  useSectionsQuery,
  type Edge,
  type TapAction,
} from './sections';

/** Ajustes de A e B (Começo aqui / Fim aqui em sequência) viram um PATCH só. */
export const SECTION_SAVE_DEBOUNCE_MS = 400;

/** O trecho novo antes de existir: só na tela, nada vai ao servidor (ADR 0027). */
export interface Draft {
  start: number;
  /** O fim gravado pelo Fim aqui, enquanto o diálogo do nome está aberto. */
  end: number | null;
}

export interface SectionEditor {
  /** `null` até a lista chegar. */
  sections: Section[] | null;
  loadError: unknown;
  /** O trecho ativo é o loop. Nenhum: a música toca inteira. */
  active: Section | null;
  /** O aviso da última ação (vazio quando não há o que dizer). */
  hint: string;
  /** Novo trecho tocado: o rascunho está aberto (com ou sem começo gravado). */
  creating: boolean;
  draft: Draft | null;
  /** Salvando o trecho novo. */
  saving: boolean;
  /** O recém-criado (pisca uma vez na lista). */
  freshId: string | null;
  /**
   * Tocar num trecho, em qualquer tela (#160, `tapAction`): no em loop, desliga; com o cursor
   * dentro, liga o loop; senão, vai para o começo (sem loop). Criando, descarta o rascunho antes.
   * `hint: false` (o "Ir para" do mixer A, onde a dica não aparece) não mexe na dica dos Trechos.
   * Devolve o que fez (`null` sem o trecho).
   */
  tap: (id: string, options?: { hint?: boolean }) => TapAction | null;
  /** Desliga o loop (nenhum trecho ativo). */
  deactivate: () => void;
  /** Tecla T (PC): vai para o começo do trecho seguinte, sem loop (`nextSectionIndex`). */
  next: () => void;
  /** Tecla L (PC): desliga o loop; sem loop, liga o do cursor ou o último (`loopTarget`). */
  toggleLoop: () => void;
  /** Novo trecho: desliga o loop (guardando o de antes) e abre o rascunho. Não grava nada. */
  newSection: () => void;
  /** Cancelar (e Esc): descarta o rascunho e volta ao loop de antes. */
  cancel: () => void;
  /** Saiu da tela de Trechos: como o Cancelar, mas sem aviso (e a dica some). O loop fica. */
  leave: () => void;
  /** Começo aqui: no trecho em loop, a ponta vai ao cursor; senão, o começo do rascunho. */
  markStart: () => void;
  /** Fim aqui: no trecho em loop, a ponta vai ao cursor; no rascunho, `true` = pedir o nome. */
  markEnd: () => boolean;
  /** Voltar do diálogo do nome: o rascunho continua, sem o fim. */
  keepDraft: () => void;
  /** Salvar trecho: cria com o nome e as pontas do rascunho. Não liga o loop. */
  create: (name: string) => void;
  /** O nome sugerido ("Trecho N", o menor N livre). */
  suggestedName: () => string;
  /** −0,1/+0,1: pausa e move o cursor (livre). `false` no começo ou no fim da música. */
  step: (delta: number) => boolean;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
}

/**
 * Os trechos de **uma** música e o loop dela (ADR 0022, ADR 0027). Montado pela tela da música
 * (`MixerScreen`), não pelas views: trocar de view ou girar não o desmonta, e o loop segue até
 * sair da música (desmontar desliga o loop no engine). Como no `useMixer`, o editor é a verdade
 * enquanto está montado: cada mudança vai na hora para a lista (e para o cache do TanStack Query)
 * e é salva logo depois. O rascunho de um trecho novo existe só aqui.
 */
export function useSectionEditor(
  sessionId: string,
  engine: AudioEngine | null,
  duration: number,
  { debounceMs = SECTION_SAVE_DEBOUNCE_MS }: { debounceMs?: number } = {},
): SectionEditor {
  const queryClient = useQueryClient();
  const onError = useErrorToast();
  // 'always': o editor só aceita a lista buscada depois de montar (abaixo), então refaz a busca
  // mesmo com o dado ainda fresco (`staleTime`), p. ex. quando o mixer acabou de buscá-lo (#137).
  const query = useSectionsQuery(sessionId, { refetchOnMount: 'always' });

  const [sections, setSections] = useState<Section[] | null>(null);
  const listRef = useRef<Section[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** O último trecho que tocou em loop: a tecla L o religa. */
  const lastIdRef = useRef<string | null>(null);
  const [hint, setHint] = useState('');
  /** Novo trecho tocado: o rascunho está aberto (com ou sem começo). */
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** O loop de antes do Novo trecho: Cancelar volta a ele. */
  const prevIdRef = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** O recém-criado pisca uma vez na lista. */
  const [freshId, setFreshId] = useState<string | null>(null);
  /** PATCHs esperando o debounce, por trecho. */
  const pendingRef = useRef(new Map<string, SectionUpdate>());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Um pedido de cada vez, na ordem, para o último sempre ganhar no servidor. */
  const chainRef = useRef<Promise<unknown>>(Promise.resolve());

  const publish = useCallback(
    (next: Section[]) => {
      const sorted = sortSections(next);
      listRef.current = sorted;
      setSections(sorted);
      queryClient.setQueryData(queryKeys.sections(sessionId), sorted);
    },
    [queryClient, sessionId],
  );

  // Carrega uma vez, com dados buscados depois de abrir (um cache velho, de outro aparelho ou
  // de outra tela, não serve: #107); um refetch depois disso não atropela o que está na tela.
  const fresh = query.isFetchedAfterMount && !query.isFetching;
  useEffect(() => {
    if (!query.data || !fresh || listRef.current) return;
    listRef.current = query.data;
    setSections(query.data);
  }, [query.data, fresh]);

  /** Depois de um erro, volta para o que o servidor tem. */
  const reload = useCallback(async () => {
    pendingRef.current.clear();
    const result = await query.refetch();
    if (result.data) publish(result.data);
  }, [query, publish]);

  const enqueue = useCallback(
    (task: () => Promise<unknown>) => {
      chainRef.current = chainRef.current.then(async () => {
        try {
          await task();
        } catch (error) {
          onError(error);
          await reload();
        }
      });
      return chainRef.current;
    },
    [onError, reload],
  );

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = [...pendingRef.current];
    pendingRef.current.clear();
    for (const [id, body] of pending) void enqueue(() => updateSection(sessionId, id, body));
  }, [enqueue, sessionId]);

  const schedule = useCallback(
    (id: string, patch: SectionUpdate, { now = false }: { now?: boolean } = {}) => {
      pendingRef.current.set(id, { ...pendingRef.current.get(id), ...patch });
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      if (now) {
        flush();
        return;
      }
      timerRef.current = setTimeout(flush, debounceMs);
    },
    [flush, debounceMs],
  );

  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  // Sair da tela salva o que estiver pendente.
  useEffect(
    () => () => {
      flushRef.current();
    },
    [],
  );

  const active = sections?.find((s) => s.id === activeId) ?? null;

  // O loop do engine segue o trecho ativo; desmontar (sair da música) desliga.
  const loopA = active?.start_s;
  const loopB = active?.end_s;
  useEffect(() => {
    if (!engine) return;
    engine.setLoop(loopA ?? null, loopB ?? null);
    return () => {
      engine.setLoop(null, null);
    };
  }, [engine, loopA, loopB]);

  const position = useCallback(() => engine?.getPosition() ?? 0, [engine]);

  /** Fecha o rascunho (sem gravar nada). */
  const closeDraft = useCallback(() => {
    setCreating(false);
    setDraft(null);
    prevIdRef.current = null;
  }, []);

  const activate = useCallback(
    (section: Section | null, { seek = true }: { seek?: boolean } = {}) => {
      setActiveId(section?.id ?? null);
      setFreshId(null);
      if (section) lastIdRef.current = section.id;
      if (section && seek) engine?.seek(section.start_s);
    },
    [engine],
  );

  /** Vai para o começo do trecho, sem loop (o 1º toque). */
  const goTo = useCallback(
    (section: Section) => {
      activate(null);
      engine?.seek(section.start_s);
    },
    [activate, engine],
  );

  const tap = useCallback(
    (id: string, { hint = true }: { hint?: boolean } = {}) => {
      const section = listRef.current?.find((s) => s.id === id);
      if (!section) return null;
      // Tocar num trecho com o rascunho aberto descarta o rascunho (o loop já estava desligado).
      const drafting = creating && draft !== null;
      if (creating) closeDraft();
      const action = tapAction(section, creating ? null : activeId, position());
      if (action === 'go') goTo(section);
      else activate(action === 'loop' ? section : null, { seek: false });
      if (hint) {
        const said =
          action === 'go'
            ? strings.sections.hintAt(section.name)
            : action === 'loop'
              ? strings.sections.hintPlaying(section.name)
              : '';
        setHint(drafting ? `${strings.sections.hintDiscarded} ${said}`.trim() : said);
      }
      return action;
    },
    [activate, activeId, closeDraft, creating, draft, goTo, position],
  );

  const deactivate = useCallback(() => {
    activate(null);
    setHint('');
  }, [activate]);

  const next = useCallback(() => {
    const list = listRef.current ?? [];
    const target = list[nextSectionIndex(list, activeId, position())];
    if (!target) return;
    closeDraft();
    goTo(target);
    setHint(strings.sections.hintAt(target.name));
  }, [position, activeId, closeDraft, goTo]);

  const toggleLoop = useCallback(() => {
    if (activeId !== null) {
      deactivate();
      return;
    }
    const list = listRef.current ?? [];
    const target = loopTarget(list, position(), lastIdRef.current);
    if (!target) return;
    closeDraft();
    activate(target.section, { seek: target.seek });
    setHint(strings.sections.hintPlaying(target.section.name));
  }, [position, activate, deactivate, activeId, closeDraft]);

  const newSection = useCallback(() => {
    if (creating) return;
    prevIdRef.current = activeId;
    setCreating(true);
    setDraft(null);
    setFreshId(null);
    setActiveId(null);
    setHint(activeId !== null ? strings.sections.hintLoopPaused : '');
  }, [creating, activeId]);

  const cancel = useCallback(() => {
    if (!creating) return;
    const drafting = draft !== null;
    const prev = listRef.current?.find((s) => s.id === prevIdRef.current) ?? null;
    closeDraft();
    // Volta ao loop de antes, sem pular: a música segue de onde está.
    activate(prev, { seek: false });
    setHint(
      drafting ? strings.sections.hintDiscarded + ' ' + strings.sections.hintNothingSaved : '',
    );
  }, [creating, draft, activate, closeDraft]);

  const leave = useCallback(() => {
    if (creating) {
      const prev = listRef.current?.find((s) => s.id === prevIdRef.current) ?? null;
      closeDraft();
      activate(prev, { seek: false });
    }
    setFreshId(null);
    setHint('');
  }, [creating, activate, closeDraft]);

  const setEdge = useCallback(
    (edge: Edge) => {
      const list = listRef.current;
      const section = list?.find((s) => s.id === activeId);
      if (!list || !section) return;
      const result = moveEdge(section, edge, position(), duration);
      if (!result.ok) {
        setHint(strings.sections.hintShort);
        return;
      }
      const length = formatSeconds(result.end_s - result.start_s);
      setHint(
        result.moved
          ? edge === 'a'
            ? strings.sections.hintStartPushed(length)
            : strings.sections.hintEndPushed(length)
          : '',
      );
      const changed = { start_s: result.start_s, end_s: result.end_s };
      if (changed.start_s === section.start_s && changed.end_s === section.end_s) return;
      publish(list.map((s) => (s.id === section.id ? { ...s, ...changed } : s)));
      schedule(section.id, changed);
    },
    [activeId, duration, position, publish, schedule],
  );

  const markStart = useCallback(() => {
    // Sem a lista (carregando ou com erro), criar apagaria os trechos da tela.
    if (listRef.current === null) return;
    if (activeId !== null) {
      setEdge('a');
      return;
    }
    const start = draftStart(position(), duration);
    if (start === null) {
      setHint(strings.sections.hintNearEnd);
      return;
    }
    if (!creating) prevIdRef.current = null;
    setHint(draft ? strings.sections.hintStartAgain(formatSectionTime(start)) : '');
    setCreating(true);
    setFreshId(null);
    setDraft({ start, end: null });
  }, [activeId, creating, draft, duration, position, setEdge]);

  const markEnd = useCallback(() => {
    if (listRef.current === null) return false;
    if (activeId !== null) {
      setEdge('b');
      return false;
    }
    if (!draft) {
      setHint(strings.sections.hintStartFirst);
      return false;
    }
    const range = draftRange(draft.start, position(), duration);
    if (!range.ok) {
      setHint(
        range.reason === 'before'
          ? strings.sections.hintEndBeforeStart(formatSectionTime(draft.start))
          : strings.sections.hintShort,
      );
      return false;
    }
    // O nome é digitado com a música parada; o rascunho guarda o fim até Salvar ou Voltar.
    engine?.pause();
    setHint('');
    setDraft({ start: draft.start, end: range.end_s });
    return true;
  }, [activeId, draft, duration, engine, position, setEdge]);

  const keepDraft = useCallback(() => {
    if (!draft || draft.end === null) return;
    setDraft({ start: draft.start, end: null });
    setHint(strings.sections.hintNotSaved);
  }, [draft]);

  const suggestedName = useCallback(
    () =>
      strings.sections.newName(
        nextSectionNumber(
          (listRef.current ?? []).map((s) => s.name),
          strings.sections.newName,
        ),
      ),
    [],
  );

  const create = useCallback(
    (name: string) => {
      const clean = name.trim();
      if (saving || !draft || draft.end === null || !clean || listRef.current === null) return;
      const body = { name: clean, start_s: draft.start, end_s: draft.end };
      setSaving(true);
      // Na fila: um ajuste salvo antes não chega depois da criação.
      flush();
      void enqueue(async () => {
        try {
          const created = await createSection(sessionId, body);
          publish([...(listRef.current ?? []), created]);
          closeDraft();
          // Não liga o loop: o trecho entra na lista e a música segue.
          setFreshId(created.id);
          setHint(strings.sections.hintCreated(created.name));
        } finally {
          setSaving(false);
        }
      });
    },
    [saving, draft, flush, enqueue, sessionId, publish, closeDraft],
  );

  const step = useCallback(
    (delta: number) => {
      if (!engine) return false;
      engine.pause();
      const target = Math.round((engine.getPosition() + delta) * 10) / 10;
      engine.seek(target);
      const end = engine.duration || duration;
      return target > 0 && (!(end > 0) || target < end);
    },
    [engine, duration],
  );

  const rename = useCallback(
    (id: string, name: string) => {
      const list = listRef.current;
      const clean = name.trim();
      if (!list || !clean) return;
      const before = list.find((s) => s.id === id)?.name;
      publish(list.map((s) => (s.id === id ? { ...s, name: clean } : s)));
      schedule(id, { name: clean }, { now: true });
      if (before !== clean) setHint(strings.sections.hintRenamed(clean));
    },
    [publish, schedule],
  );

  const remove = useCallback(
    (id: string) => {
      const list = listRef.current;
      if (!list) return;
      const name = list.find((s) => s.id === id)?.name;
      pendingRef.current.delete(id);
      publish(list.filter((s) => s.id !== id));
      if (id === activeId) activate(null);
      if (name !== undefined) setHint(strings.sections.hintRemoved(name));
      void enqueue(() => deleteSection(sessionId, id));
    },
    [publish, activeId, activate, enqueue, sessionId],
  );

  return {
    sections,
    loadError: query.error,
    active,
    hint,
    creating,
    draft,
    saving,
    freshId,
    tap,
    deactivate,
    next,
    toggleLoop,
    newSection,
    cancel,
    leave,
    markStart,
    markEnd,
    keepDraft,
    create,
    suggestedName,
    step,
    rename,
    remove,
  };
}
