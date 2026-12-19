import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

import {
  createPracticeAttempt,
  getPracticeAttempt,
  getPracticeSummary,
  listPracticeAttempts,
  listRudiments,
} from '../../api/endpoints';
import { queryKeys } from '../../app/queryKeys';
import { attemptBody } from '../../practice/attempt';
import type { Tentativa } from '../../practice/types';

/**
 * Os 40 rudimentos com o treino de cada um (BPM limpo, primeira limpa, última tentativa). O dado
 * dos rudimentos é fixo; o treino só muda quando uma tentativa é guardada, que invalida a lista.
 */
export function useRudiments() {
  return useQuery({
    queryKey: queryKeys.rudiments,
    queryFn: ({ signal }) => listRudiments(signal),
    staleTime: Infinity,
  });
}

/** Manda a tentativa ao PC ao fim (#295): o PC analisa, guarda e devolve o resultado. */
export function useSaveAttempt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tentativa: Tentativa) => createPracticeAttempt(attemptBody(tentativa)),
    onSuccess: (attempt) => {
      // A tela de resultado abre com o que o POST devolveu, sem ir ao PC de novo.
      queryClient.setQueryData(queryKeys.practiceAttempt(attempt.id), attempt);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.rudiments }),
        queryClient.invalidateQueries({ queryKey: queryKeys.practiceProgress }),
      ]);
    },
  });
}

/** Uma tentativa guardada com o resultado (#296): a tentativa não muda depois de guardada. */
export function usePracticeAttempt(id: string) {
  return useQuery({
    queryKey: queryKeys.practiceAttempt(id),
    queryFn: ({ signal }) => getPracticeAttempt(id, signal),
    staleTime: Infinity,
  });
}

/**
 * As tentativas da mais nova à mais antiga (#297): de um rudimento, com o histórico dele, ou de
 * todos (`null`, as últimas tentativas do Seu treino). Só mudam quando uma tentativa é guardada.
 */
export function usePracticeAttempts(rudiment: number | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.practiceAttempts(rudiment),
    queryFn: ({ signal }) => listPracticeAttempts(rudiment, signal),
    staleTime: Infinity,
    enabled,
  });
}

/** Minutos da hora local do aparelho menos o UTC (−180 em Brasília). */
export function tzOffset(now = new Date()): number {
  return -now.getTimezoneOffset();
}

/**
 * Os números do Seu treino (#297), nos dias do aparelho. "Hoje" muda à meia-noite, então o resumo
 * vale até a próxima visita (sem `staleTime` infinito) e cai a cada tentativa guardada.
 */
export function usePracticeSummary() {
  const offset = tzOffset();
  return useQuery({
    queryKey: queryKeys.practiceSummary(offset),
    queryFn: ({ signal }) => getPracticeSummary(offset, signal),
  });
}

/** Largura do elemento (ResizeObserver); sem layout (testes), devolve `fallback`. */
export function useElementWidth(ref: RefObject<HTMLElement | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, [ref]);
  return width;
}

/**
 * Quantas linhas da sequência cabem sem rolar a tela (#292): a tela tem a altura da janela, e o
 * respiro (`spacer`, com `flex: 1`) é o que sobra. Sobrando uma linha, ganha uma; transbordando,
 * perde as que faltam. Fica entre 1 e `max`; sem layout (testes), fica em `max`.
 */
export function useFitRows(
  rootRef: RefObject<HTMLElement | null>,
  spacerRef: RefObject<HTMLElement | null>,
  rowStep: number,
  max: number,
): number {
  const [rows, setRows] = useState(max);
  useLayoutEffect(() => {
    const root = rootRef.current;
    const spacer = spacerRef.current;
    if (!root || !spacer) return;
    const fit = () => {
      if (root.clientHeight === 0) return;
      const over = root.scrollHeight - root.clientHeight;
      const free = spacer.offsetHeight;
      setRows((r) => {
        if (over > 1) return Math.max(1, r - Math.ceil(over / rowStep));
        if (free >= rowStep) return Math.min(max, r + Math.floor(free / rowStep));
        return r;
      });
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(root);
    return () => {
      ro.disconnect();
    };
  });
  return rows;
}
