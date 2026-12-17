/**
 * Smoke E2E (#38): o app construído (`frontend/dist`) servido pelo backend com o pipeline falso,
 * como em produção, numa pasta de dados nova a cada rodada. `npm run e2e` (veja o CLAUDE.md).
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = '8011';
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CI = Boolean(process.env.CI);

// Avaliado de novo em cada worker: a pasta é criada uma vez e herdada pela env.
process.env.STEMMA_E2E_STORAGE ??= mkdtempSync(join(tmpdir(), 'stemma-e2e-'));

// Chromium com toque e mobile (Pixel 7): sem WebKit, o celular do app é Android.
const phone = devices['Pixel 7'];

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  outputDir: 'test-results',
  // Um backend single-user com SQLite: tudo em série, cada teste com uma música própria.
  fullyParallel: false,
  workers: 1,
  // Flake aparece em vez de ser escondido; o trace fica para depurar a falha.
  retries: 0,
  forbidOnly: CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // No CI usa o Chrome que já vem no runner (sem download); local, o Chromium do Playwright.
    channel: CI ? 'chrome' : undefined,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    acceptDownloads: true,
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'celular',
      use: {
        viewport: phone.viewport,
        deviceScaleFactor: phone.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
        userAgent: phone.userAgent,
      },
    },
  ],
  webServer: {
    // `--no-sync`: não mexe no venv (no PC, o `uv sync` sem flags tiraria o grupo pipeline).
    command:
      'uv run --no-sync alembic upgrade head && ' +
      `uv run --no-sync uvicorn app.main:app --host 127.0.0.1 --port ${PORT}`,
    cwd: resolve(import.meta.dirname, '../backend'),
    url: `${BASE_URL}/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
    stderr: 'pipe',
    // Tudo fixado aqui: o `.env` do PC não muda o teste (a env vence o `.env`).
    env: {
      STEMMA_FAKE_PIPELINE: '1',
      FAKE_PIPELINE_SECONDS: '3',
      STORAGE_ROOT: process.env.STEMMA_E2E_STORAGE,
      DATABASE_URL: '',
      SERVE_FRONTEND_DIR: resolve(import.meta.dirname, 'dist'),
      HOST: '127.0.0.1',
      PORT,
      CORS_ORIGINS: '[]',
      UPDATE_TASK: '',
      YTDLP_UPDATE_TASK: '',
      GOOGLE_OAUTH_CLIENT_SECRET: '',
      LOG_LEVEL: 'WARNING',
    },
  },
});
