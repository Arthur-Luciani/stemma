import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';

/**
 * Quantas entradas do histórico o painel da nuvem (PC, #190) empilhou desde a tela de onde se
 * entrou. Quem abre o painel grava `panelDepth` no `state`; fechar (✕, Esc, o véu) volta tudo de
 * uma vez, sem deixar uma entrada que reabriria o painel. O ‹ e o back sobem um nível só.
 */
interface PanelState {
  panelDepth?: number;
}

/** O `state` do link para `/nuvem`: a busca da Biblioteca ao fundo e a profundidade do painel. */
export function usePanelEntryState(library: object | undefined): object {
  const location = useLocation();
  const current = (location.state as PanelState | null)?.panelDepth ?? 0;
  // O Sobre aberto pelo ⓘ é uma entrada do histórico (`urlParam`): fechar passa por ela também.
  const fromAbout = (location.state as { urlParam?: string } | null)?.urlParam === 'sobre';
  return { ...library, panelDepth: current > 0 ? current + 1 : fromAbout ? 2 : 1 };
}

/** O `state` do próximo passo dentro do painel (Alterar o limite), mantendo o fundo. */
export function useDeeperPanelState(): object {
  const location = useLocation();
  const state = (location.state as (PanelState & object) | null) ?? {};
  return { ...state, panelDepth: (state.panelDepth ?? 0) + 1 };
}

/** Fecha o painel inteiro: volta as entradas que ele empilhou ou, num link direto, vai à Biblioteca. */
export function useClosePanel() {
  const location = useLocation();
  const navigate = useNavigate();
  const depth = (location.state as PanelState | null)?.panelDepth ?? 0;
  return useCallback(() => {
    // O `idx` do histórico (como no `useGoBack`) diz se as entradas empilhadas ainda existem.
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    const stacked = idx !== undefined ? idx >= depth : location.key !== 'default';
    if (depth > 0 && stacked) void navigate(-depth);
    else void navigate('/', { replace: true });
  }, [depth, location.key, navigate]);
}
