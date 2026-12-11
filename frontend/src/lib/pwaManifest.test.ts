import { describe, expect, it } from 'vitest';
import { BG_BASE, pwaManifest } from './pwaManifest';

describe('pwaManifest', () => {
  it('não tem theme_color: a barra de navegação do Android segue o tema do sistema (#207)', () => {
    expect(pwaManifest.theme_color).toBeUndefined();
  });

  it('mantém a splash clara e a trava em retrato', () => {
    expect(pwaManifest.background_color).toBe(BG_BASE);
    expect(pwaManifest.orientation).toBe('portrait');
    expect(pwaManifest.display).toBe('standalone');
  });
});
