/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { pwaManifest } from './src/lib/pwaManifest.ts';

const BACKEND = 'http://127.0.0.1:8010';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // O SW novo espera o usuário tocar em "Recarregar" (UpdatePrompt).
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: [
        'favicon.svg',
        'favicon-32x32.png',
        'favicon-16x16.png',
        'apple-touch-icon-180x180.png',
      ],
      manifest: pwaManifest,
      workbox: {
        // Só o app shell. Stems, peaks, exports e API nunca passam pelo cache do SW.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
        navigateFallback: '/index.html',
        // /microfone-teste.html: página temporária do teste do microfone no pad; sai com ela.
        navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/health/, /^\/microfone-teste/],
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
      },
    }),
    {
      // Guarda do manifest GERADO (o vite-plugin-pwa põe `theme_color` padrão se faltar; #207).
      name: 'stemma:manifest-sem-theme-color',
      enforce: 'post',
      writeBundle(options) {
        const file = join(options.dir ?? 'dist', 'manifest.webmanifest');
        const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
        if ('theme_color' in manifest) {
          throw new Error('manifest.webmanifest não pode ter theme_color (#207).');
        }
      },
    },
  ],
  server: {
    port: 5183,
    strictPort: true,
    // IPv4 explícito: no Windows `localhost` vira só ::1 e o `tailscale serve` aponta para 127.0.0.1.
    host: '127.0.0.1',
    // Acesso pelo celular via `tailscale serve` (*.ts.net).
    allowedHosts: ['.ts.net'],
    proxy: {
      '/api': BACKEND,
      '/health': BACKEND,
      '/ws': { target: BACKEND, ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // O módulo virtual do vite-plugin-pwa não existe no Vitest; o fake simula versão nova.
    alias: { 'virtual:pwa-register/react': '/src/test/pwaRegister.ts' },
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
});
