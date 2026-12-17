/**
 * As imagens do README e do site, tiradas da demo (docs/demo/biblioteca.json). Gravam direto em
 * `docs/assets/` (o site copia de lá ao publicar): rodar de novo depois de mudar a tela ou a
 * carga atualiza todas.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../../..');
const ASSETS = resolve(ROOT, 'docs/assets');

interface Fixture {
  now: string;
  search?: { query: string };
}
const fixture = JSON.parse(
  readFileSync(resolve(ROOT, 'docs/demo/biblioteca.json'), 'utf-8'),
) as Fixture;
// A música aberta nos prints do mixer, e o trecho que fica em loop.
const SONG = 'ST-008';
const SECTION = 'Refrão';

test.beforeEach(async ({ page }) => {
  // O "agora" da carga: "ontem", "há 3 dias" saem sempre iguais.
  await page.clock.setFixedTime(new Date(fixture.now));
});

/** Espera a tela assentar (fontes, capas, ondas) e grava o print. */
async function shoot(page: Page, ...paths: string[]): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Um quadro a mais para o painel de LED desenhar.
  await page.waitForTimeout(500);
  for (const path of paths) await page.screenshot({ path, animations: 'disabled' });
}

async function sessionUrl(page: Page, code: string): Promise<string> {
  const response = await page.request.get('/api/sessions');
  const body = (await response.json()) as { items: { id: string; code: string }[] };
  const session = body.items.find((item) => item.code === code);
  if (!session) throw new Error(`${code} não está na demo`);
  return `/sessions/${session.id}`;
}

/**
 * Abre a música e põe o trecho em loop (o loop não é salvo, ADR 0022): no celular pelo "Ir para",
 * no PC pela lista da coluna de trechos. O toque vai ao começo e, com o cursor nele, liga o loop;
 * toca até o rótulo dizer que está em loop (no máximo 3 vezes, para não desligar sem querer).
 */
async function openSongInLoop(page: Page, isMobile: boolean): Promise<void> {
  await page.goto(await sessionUrl(page, SONG));
  await expect(page.getByRole('radiogroup', { name: 'Presets' })).toBeVisible();
  const key = page.getByRole('button', {
    name: new RegExp(
      isMobile ? `^(Ir para|Ouvir|Desligar o loop de) ${SECTION}( em loop)?, em ` : `^${SECTION}, `,
    ),
  });
  const looping = isMobile
    ? new RegExp(`^Desligar o loop de ${SECTION}, em `)
    : new RegExp(`^${SECTION}, .*em loop\\. Toque para desligar`);
  for (let tap = 0; tap < 3; tap += 1) {
    const label = (await key.getAttribute('aria-label')) ?? '';
    process.stdout.write(`[prints] ${label}\n`);
    if (looping.test(label)) break;
    await key.click();
    await page.waitForTimeout(300);
  }
  // No PC, se o toque não ligou o loop, o atalho L liga o loop do trecho do cursor.
  if (!isMobile && !looping.test((await key.getAttribute('aria-label')) ?? '')) {
    await page.keyboard.press('l');
  }
  await expect(key).toHaveAccessibleName(looping);
}

test.describe('celular', () => {
  test.skip(({ isMobile }) => !isMobile, 'só no celular');

  test('Biblioteca', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
    await shoot(page, resolve(ASSETS, 'celular-biblioteca.png'));
  });

  test('Adicionar', async ({ page }) => {
    await page.goto('/add');
    const search = page.getByRole('searchbox', { name: 'Buscar música' });
    await search.fill(fixture.search?.query ?? '');
    await search.press('Enter');
    const results = page.getByRole('list', { name: 'Resultados da busca' });
    await expect(results.locator('button[aria-pressed]')).toHaveCount(3);
    await search.blur();
    await shoot(page, resolve(ASSETS, 'celular-adicionar.png'));
  });

  // Sem loop: com ele a linha do loop ocupa o visor e as faixas dos stems ficam no mínimo (76 px),
  // com a última rolando para baixo do puxador do Treino.
  test('Mixagem', async ({ page }) => {
    await page.goto(await sessionUrl(page, SONG));
    await page.getByRole('button', { name: 'Mixagem', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mixagem' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Outros' })).toBeInViewport({ ratio: 1 });
    await shoot(page, resolve(ASSETS, 'celular-ajustar.png'));
  });

  test('Mixer, Trechos e Treino', async ({ page }) => {
    await openSongInLoop(page, true);
    await shoot(page, resolve(ASSETS, 'celular-mixer.png'));

    await page.getByRole('button', { name: 'Trechos e loop' }).click();
    await expect(page.getByRole('heading', { name: 'Trechos' })).toBeVisible();
    await shoot(page, resolve(ASSETS, 'celular-trechos.png'));
    await page.goBack();

    await page.getByRole('button', { name: /^Treino\./ }).click();
    const training = page.getByRole('dialog', { name: 'Treino' });
    await expect(training).toBeVisible();
    // Treino em uso: 80% e subindo 2 BPM a cada volta do Refrão.
    await training.getByRole('button', { name: /^80 por cento/ }).click();
    await training.getByRole('button', { name: 'Subir 2 BPM a cada volta' }).click();
    await shoot(page, resolve(ASSETS, 'celular-treino.png'));
  });
});

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'só no desktop');

  test('Mixer', async ({ page }) => {
    await openSongInLoop(page, false);
    await shoot(page, resolve(ASSETS, 'mixer-desktop.png'));
  });

  test('Biblioteca', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
    await shoot(page, resolve(ASSETS, 'biblioteca-desktop.png'));
  });
});
