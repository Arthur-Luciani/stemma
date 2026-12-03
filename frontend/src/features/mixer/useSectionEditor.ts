import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { createSection, deleteSection, updateSection } from '../../api/endpoints';
import type { Section, SectionUpdate } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { useErrorToast } from '../../app/useErrorToast';
import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
import {
  EDGE_LABEL,
  formatSectionTime,
  loopTarget,
  moveEdge,
  nextSectionIndex,
  newSectionRange,
  sectionAt,
  sortSections,
  useSectionsQuery,
  type Edge,
} from './sections';

/** O menor N sem um "Trecho N" na lista (excluir o 1 não repete o 2). */
function nextNumber(list: readonly Section[]): number {
  const taken = new Set(list.map((s) => s.name));
  let n = 1;
  while (taken.has(strings.sections.newName(n))) n += 1;
  return n;
}

/** Ajustes de A e B (±0,1 em sequência) viram um PATCH só. */
export const SECTION_SAVE_DEBOUNCE_MS = 400;

export interface SectionEditor {
  /** `null` até a lista chegar. */
  sections: Section[] | null;
  loadError: unknown;
  /** O trecho ativo é o loop. Nenhum: a música toca inteira. */
  active: Section | null;
  hint: string;
  creating: boolean;
  /** Liga o loop do trecho (e pula para o A); no ativo, desliga. */
  toggle: (id: string) => void;
  /** Desliga o loop (nenhum trecho ativo). */
  deactivate: () => void;
  /** Tecla T (PC): o loop passa para o trecho seguinte (`nextSectionIndex`). */
  next: () => void;
  /** Tecla L (PC): desliga o loop; sem loop, liga o do cursor ou o último (`loopTarget`). */
  toggleLoop: () => void;
  /** Mapa da música: pula para `seconds` e ativa o trecho que estiver ali. */
  jumpTo: (seconds: number) => void;
  /** Marcar aqui: a ponta vai para o cursor. */
  mark: (edge: Edge) => void;
  /** ±0,1. */
  nudge: (edge: Edge, delta: number) => void;
  create: () => void;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
}

/**
 * Edição dos trechos de **uma** música e o loop dela (ADR 0022). Como no `useMixer`, a tela é a
 * verdade enquanto está aberta: cada mudança vai na hora para a lista (e para o cache do
 * TanStack Query, que o "Ir para" lê) e é salva logo depois. O loop só existe enquanto o hook
 * está montado: sair da tela desliga o loop no engine.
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
  const [hint, setHint] = useState<string>(strings.sections.hintIdle);
  const [creating, setCreating] = useState(false);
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

  // O loop do engine segue o trecho ativo; desmontar (sair da tela) desliga.
  const loopA = active?.start_s;
  const loopB = active?.end_s;
  useEffect(() => {
    if (!engine) return;
    engine.setLoop(loopA ?? null, loopB ?? null);
    return () => {
      engine.setLoop(null, null);
    };
  }, [engine, loopA, loopB]);

  const activate = useCallback(
    (section: Section | null, { seek = true }: { seek?: boolean } = {}) => {
      setActiveId(section?.id ?? null);
      if (section) lastIdRef.current = section.id;
      if (!section) {
        setHint(strings.sections.hintIdle);
        return;
      }
      if (seek) engine?.seek(section.start_s);
      setHint(strings.sections.hintPlaying(section.name));
    },
    [engine],
  );

  const toggle = useCallback(
    (id: string) => {
      const section = listRef.current?.find((s) => s.id === id) ?? null;
      activate(id === activeId ? null : section);
    },
    [activate, activeId],
  );

  const deactivate = useCallback(() => {
    activate(null);
  }, [activate]);

  const next = useCallback(() => {
    const list = listRef.current ?? [];
    const target = list[nextSectionIndex(list, activeId, engine?.getPosition() ?? 0)];
    if (target) activate(target);
  }, [engine, activate, activeId]);

  const toggleLoop = useCallback(() => {
    if (activeId !== null) {
      activate(null);
      return;
    }
    const list = listRef.current ?? [];
    const target = loopTarget(list, engine?.getPosition() ?? 0, lastIdRef.current);
    if (target) activate(target.section, { seek: target.seek });
  }, [engine, activate, activeId]);

  const jumpTo = useCallback(
    (seconds: number) => {
      engine?.seek(seconds);
      const list = listRef.current ?? [];
      const hit = list[sectionAt(list, seconds)];
      // Fora de todo trecho, o loop termina: a música toca inteira a partir dali.
      if (!hit) {
        if (activeId !== null) activate(null);
      } else if (hit.id !== activeId) activate(hit, { seek: false });
    },
    [engine, activate, activeId],
  );

  const setEdge = useCallback(
    (edge: Edge, seconds: number, marked: boolean) => {
      const list = listRef.current;
      const section = list?.find((s) => s.id === activeId);
      if (!list || !section) return;
      const result = moveEdge(section, edge, seconds, duration);
      const label = EDGE_LABEL[edge];
      if (!result.ok) {
        setHint(
          result.reason === 'aBeforeB'
            ? strings.sections.hintABeforeB(formatSectionTime(section.end_s))
            : result.reason === 'bAfterA'
              ? strings.sections.hintBAfterA(formatSectionTime(section.start_s))
              : strings.sections.hintEnd,
        );
        return;
      }
      const time = formatSectionTime(result.value);
      setHint(
        marked ? strings.sections.hintMarked(label, time) : strings.sections.hintMoved(label, time),
      );
      const changed = { start_s: result.start_s, end_s: result.end_s };
      if (changed.start_s === section.start_s && changed.end_s === section.end_s) return;
      publish(list.map((s) => (s.id === section.id ? { ...s, ...changed } : s)));
      schedule(section.id, changed);
    },
    [activeId, duration, publish, schedule],
  );

  const mark = useCallback(
    (edge: Edge) => {
      setEdge(edge, engine?.getPosition() ?? 0, true);
    },
    [engine, setEdge],
  );

  const nudge = useCallback(
    (edge: Edge, delta: number) => {
      const section = listRef.current?.find((s) => s.id === activeId);
      if (!section) return;
      setEdge(edge, (edge === 'a' ? section.start_s : section.end_s) + delta, false);
    },
    [activeId, setEdge],
  );

  const create = useCallback(() => {
    if (creating) return;
    const list = listRef.current ?? [];
    const range = newSectionRange(engine?.getPosition() ?? 0, duration);
    const body = { name: strings.sections.newName(nextNumber(list)), ...range };
    setCreating(true);
    // Na fila: um ajuste salvo antes não chega depois da criação.
    flush();
    void enqueue(async () => {
      try {
        const created = await createSection(sessionId, body);
        publish([...(listRef.current ?? []), created]);
        setActiveId(created.id);
        setHint(strings.sections.hintCreated);
      } finally {
        setCreating(false);
      }
    });
  }, [creating, engine, duration, flush, enqueue, sessionId, publish]);

  const rename = useCallback(
    (id: string, name: string) => {
      const list = listRef.current;
      const clean = name.trim();
      if (!list || !clean) return;
      publish(list.map((s) => (s.id === id ? { ...s, name: clean } : s)));
      schedule(id, { name: clean }, { now: true });
    },
    [publish, schedule],
  );

  const remove = useCallback(
    (id: string) => {
      const list = listRef.current;
      if (!list) return;
      pendingRef.current.delete(id);
      publish(list.filter((s) => s.id !== id));
      if (id === activeId) activate(null);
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
    toggle,
    deactivate,
    next,
    toggleLoop,
    jumpTo,
    mark,
    nudge,
    create,
    rename,
    remove,
  };
}
