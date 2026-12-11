/**
 * Manifest do PWA (usado pelo vite-plugin-pwa em `vite.config.ts`).
 *
 * Sem `theme_color` de propósito (#207): no app instalado (WebAPK) o Chrome do Android pinta a
 * barra de navegação/gestos com o `theme_color` do manifest, fixado na instalação, e o manifest
 * não tem cor por tema. Sem ele, a barra fica na cor padrão da plataforma e segue o tema do
 * sistema. A barra de status continua seguindo as metas `theme-color` do `index.html`.
 * Limite: se o tema escolhido no app for diferente do do sistema, a barra segue o do sistema.
 */

/** Igual ao --bg do tema claro: fundo da splash do Android. */
export const BG_BASE = '#f6f1e4';

import type { ManifestOptions } from 'vite-plugin-pwa';

export const pwaManifest: Partial<ManifestOptions> = {
  id: '/',
  name: 'Stemma',
  short_name: 'Stemma',
  description: 'Separe músicas em voz, bateria, baixo e outros, e mixe cada parte.',
  lang: 'pt-BR',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: BG_BASE,
  // O vite-plugin-pwa injeta `#42b883` quando a chave não existe; `undefined` explícito a remove.
  theme_color: undefined,
  // Trava em pé no Android com o app instalado; o aviso de girar cobre o resto (#201).
  orientation: 'portrait',
  icons: [
    { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    {
      src: 'maskable-icon-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
};
