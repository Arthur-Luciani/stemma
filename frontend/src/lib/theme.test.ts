import { act, renderHook } from '@testing-library/react';

import {
  applyTheme,
  readThemePreference,
  setThemePreference,
  THEME_BG,
  THEME_STORAGE_KEY,
  useThemePreference,
} from './theme';

function addMeta(media: string): HTMLMetaElement {
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.media = media;
  document.head.append(meta);
  return meta;
}

describe('tema', () => {
  let light: HTMLMetaElement;
  let dark: HTMLMetaElement;

  beforeEach(() => {
    light = addMeta('(prefers-color-scheme: light)');
    dark = addMeta('(prefers-color-scheme: dark)');
  });

  afterEach(() => {
    light.remove();
    dark.remove();
  });

  it('sem nada salvo segue o sistema', () => {
    expect(readThemePreference()).toBe('auto');
    applyTheme('auto');
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(light.content).toBe(THEME_BG.light);
    expect(dark.content).toBe(THEME_BG.dark);
  });

  it('valor estranho no storage vale como automático', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'roxo');
    expect(readThemePreference()).toBe('auto');
  });

  it('fixar o escuro grava, aplica no <html> e pinta as duas barras de status', () => {
    setThemePreference('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(light.content).toBe(THEME_BG.dark);
    expect(dark.content).toBe(THEME_BG.dark);
  });

  it('voltar para automático apaga a preferência', () => {
    setThemePreference('light');
    setThemePreference('auto');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('sem storage, o tema vale até recarregar', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    expect(() => {
      setThemePreference('light');
    }).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('light');
    spy.mockRestore();
  });

  it('o hook acompanha a troca', () => {
    const { result } = renderHook(() => useThemePreference());
    expect(result.current[0]).toBe('auto');
    act(() => {
      result.current[1]('dark');
    });
    expect(result.current[0]).toBe('dark');
  });
});
