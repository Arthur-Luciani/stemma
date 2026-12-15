import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { PANEL_PARAM, PRESET_PARAM, PRESETS_PANEL, PRESETS_VIEW } from './views';

/** Parâmetro que abriu a entrada atual do histórico (o mesmo estado do `useUrlParam`). */
const pushedBy = (state: unknown): string | undefined =>
  (state as { urlParam?: string } | null)?.urlParam;

/**
 * Navegação do gerenciador de presets (ADR 0023): a tela do celular (`?view=presets`) ou o
 * painel do PC (`?painel=presets`), com o editor em `&preset=…`. O back (do Android ou do
 * navegador) volta sempre de onde se veio: editor → lista (ou → a tela de antes, se o editor
 * abriu direto) e lista → a tela de antes (Mixagem, ou os Trechos no PC).
 */
export function usePresetsNav(where: 'screen' | 'panel' = 'screen') {
  const [key, value] = where === 'screen' ? ['view', PRESETS_VIEW] : [PANEL_PARAM, PRESETS_PANEL];
  // A tela do celular troca com View Transition (#244, ADR 0024); o painel do PC não.
  const screen = where === 'screen';
  const location = useLocation();
  const navigate = useNavigate();

  /**
   * Abre a lista (ou o editor, com `preset`). `replacing`: um parâmetro aberto (a gaveta Todos)
   * que dá lugar à tela; o back volta direto para onde a gaveta estava.
   */
  const open = useCallback(
    (preset?: string, replacing?: string) => {
      const search = new URLSearchParams(location.search);
      const replace = replacing !== undefined && pushedBy(location.state) === replacing;
      if (replacing) search.delete(replacing);
      search.set(key, value);
      if (preset) search.set(PRESET_PARAM, preset);
      else search.delete(PRESET_PARAM);
      void navigate(
        { search: search.toString() },
        { replace, state: { urlParam: key }, viewTransition: screen },
      );
    },
    [key, value, screen, location.search, location.state, navigate],
  );

  /** Da lista para o editor: empilha, e o ✕ (ou o back) volta para a lista. */
  const edit = useCallback(
    (preset: string) => {
      const search = new URLSearchParams(location.search);
      search.set(PRESET_PARAM, preset);
      void navigate({ search: search.toString() }, { state: { urlParam: PRESET_PARAM } });
    },
    [location.search, navigate],
  );

  /** ✕ do editor: volta de onde veio (a lista, ou a Mixagem se o editor abriu direto). */
  const closeEditor = useCallback(() => {
    if (pushedBy(location.state)) {
      void navigate(-1);
      return;
    }
    const search = new URLSearchParams(location.search);
    search.delete(PRESET_PARAM);
    void navigate({ search: search.toString() }, { replace: true });
  }, [location.search, location.state, navigate]);

  /** Depois de salvar: a lista, mostrando o aviso; o ‹ dela volta de onde se veio. */
  const savedToList = useCallback(() => {
    if (pushedBy(location.state) === PRESET_PARAM) {
      void navigate(-1);
      return;
    }
    const search = new URLSearchParams(location.search);
    search.delete(PRESET_PARAM);
    void navigate(
      { search: search.toString() },
      { replace: true, state: location.state as unknown },
    );
  }, [location.search, location.state, navigate]);

  /** ‹ da lista: volta para a tela de antes (a Mixagem, os Trechos do PC). */
  const closeList = useCallback(() => {
    if (pushedBy(location.state) === key) {
      void navigate(-1);
      return;
    }
    const search = new URLSearchParams(location.search);
    search.delete(key);
    search.delete(PRESET_PARAM);
    void navigate({ search: search.toString() }, { replace: true, viewTransition: screen });
  }, [key, screen, location.search, location.state, navigate]);

  return { open, edit, closeEditor, savedToList, closeList };
}
