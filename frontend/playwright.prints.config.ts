/**
 * Prints do README e do site (docs/demo): o app construído servido pelo backend com a demo
 * carregada (`app.cli demo-seed`), sempre a mesma biblioteca. `npm run prints` grava as imagens
 * em `docs/assets/` (veja docs/desenvolvimento.md).
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = '8012';
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CI = Boolean(process.env.CI);
const FIXTURE = resolve(import.meta.dirname, '../docs/demo/biblioteca.json');

// Avaliado de novo em cada worker: a pasta é criada uma vez e herdada pela env.
process.env.STEMMA_PRINTS_STORAGE ??= mkdtempSync(join(tmpdir(), 'stemma-prints-'));

const phone = devices['Pixel 7'];
// Um celular Android grande, perto do que o Arthur usa (a tela inteira do Pixel 7). O viewport do
// Pixel 7 no Playwright (412×839) fica 1 px abaixo do degrau de 840 px e mostra as teclas e as
// faixas no jogo compacto; o de referência do design (390×844) aperta a Mixagem (#282).
const PHONE_VIEWPORT = { width: 412, height: 915 };

export default defineConfig({
  testDir: 'e2e/prints',
  testMatch: '**/*.prints.ts',
  outputDir: 'test-results/prints',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: CI,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    channel: CI ? 'chrome' : undefined,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'celular',
      use: {
        viewport: PHONE_VIEWPORT,
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        userAgent: phone.userAgent,
      },
    },
  ],
  webServer: {
    // Banco novo a cada rodada: as migrations, a carga da demo e o app.
    command:
      'uv run --no-sync alembic upgrade head && ' +
      `uv run --no-sync python -m app.cli demo-seed --fixture "${FIXTURE}" && ` +
      `uv run --no-sync uvicorn app.main:app --host 127.0.0.1 --port ${PORT}`,
    cwd: resolve(import.meta.dirname, '../backend'),
    url: `${BASE_URL}/health`,
    reuseExistingServer: false,
    // A carga grava o silêncio dos stems de 8 músicas (uns 30 s).
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      STEMMA_FAKE_PIPELINE: '1',
      DEMO_FIXTURE: FIXTURE,
      STORAGE_ROOT: process.env.STEMMA_PRINTS_STORAGE,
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
