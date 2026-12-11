import { useSyncExternalStore } from 'react';

/**
 * Tema claro/escuro. `auto` segue o sistema (prefers-color-scheme); `light`/`dark` fixam o
 * tema neste aparelho (localStorage). O CSS de `styles/tokens.css` lê `data-theme` no <html>.
 * O `index.html` aplica a preferência salva antes do primeiro paint, com a mesma chave.
 */
export type ThemePreference = 'auto' | 'light' | 'dark';

export const THEME_STORAGE_KEY = 'stemma.theme';

/** Fundo de cada tema (`--bg`), para a barra de status do navegador. */
export const THEME_BG = { light: '#f6f1e4', dark: '#14130f' } as const;

const listeners = new Set<() => void>();
let current: ThemePreference | null = null;

function isPreference(value: unknown): value is ThemePreference {
  return value === 'auto' || value === 'light' || value === 'dark';
}

export function readThemePreference(): ThemePreference {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(saved) ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

/** Aplica no documento: `data-theme` e a cor da barra de status (metas `theme-color`). */
export function applyTheme(preference: ThemePreference): void {
  const root = document.documentElement;
  if (preference === 'auto') delete root.dataset.theme;
  else root.dataset.theme = preference;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const own = meta.media.includes('dark') ? THEME_BG.dark : THEME_BG.light;
    meta.content = preference === 'auto' ? own : THEME_BG[preference];
  }
  // color-scheme faz os controles nativos e o fundo padrão do documento seguirem o tema do app.
  // Não pinta a barra de navegação do Android no app instalado: essa cor vem do `theme_color`
  // do manifest, fixado na instalação (#207; ver o PR da correção).
  const scheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (scheme) scheme.content = preference === 'auto' ? 'light dark' : preference;
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'auto') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Sem storage (aba privada, bloqueio): o tema vale só até recarregar.
  }
  current = preference;
  applyTheme(preference);
  listeners.forEach((listener) => {
    listener();
  });
}

function snapshot(): ThemePreference {
  current ??= readThemePreference();
  return current;
}

/** Preferência atual e como trocá-la (o seletor do "Sobre o Stemma"). */
export function useThemePreference(): [ThemePreference, (value: ThemePreference) => void] {
  const value = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    snapshot,
    () => 'auto' as const,
  );
  return [value, setThemePreference];
}

/** Testes: esquece a preferência em memória. */
export function resetThemeForTests(): void {
  current = null;
}
