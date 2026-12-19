/**
 * Histórico e Seu treino (#297): com tentativas guardadas pela API e analisadas pelo backend de
 * verdade, as duas telas mostram os números e nada transborda de lado nas telas do celular.
 */
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { isDesktop, saveAttempt, type Rud } from './flow';

const SCREENS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 412, height: 915 },
];

async function sideOverflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.scrollingElement ?? document.documentElement;
    return doc.scrollWidth - window.innerWidth;
  });
}

test('histórico e Seu treino com tentativas de verdade', async ({ page, request }) => {
  test.skip(isDesktop(page), 'as telas de referência são as do celular');
  const list = await request.get('/api/practice/rudiments');
  const rud = ((await list.json()) as { items: Rud[] }).items.find((r) => r.n === 16);
  if (!rud) throw new Error('Paradiddle');
  await saveAttempt(request, rud, 70, false);
  await saveAttempt(request, rud, 74, true);
  await saveAttempt(request, rud, 74, false);

  for (const size of SCREENS) {
    await page.setViewportSize(size);
    await page.goto('/pratica/16/historico');
    await expect(page.getByRole('heading', { name: 'Single Paradiddle' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Tentativas por BPM/ })).toBeVisible();
    await expect(page.getByText('Todas as tentativas')).toBeVisible();
    expect(await sideOverflow(page), 'o histórico não transborda de lado').toBeLessThanOrEqual(0);
    await page.getByRole('tab', { name: 'Notas' }).click();
    await expect(page.getByRole('heading', { name: 'Qual nota escapa sempre?' })).toBeVisible();
    expect(await sideOverflow(page), 'a folha de Notas cabe').toBeLessThanOrEqual(0);

    await page.goto('/pratica/treino');
    await expect(page.getByRole('heading', { name: 'Seu treino', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: /Single Paradiddle/ })).toBeVisible();
    expect(await sideOverflow(page), 'o Seu treino não transborda de lado').toBeLessThanOrEqual(0);
  }

  // A lista: o painel mostra o treino e abre a página.
  await page.goto('/pratica');
  await page.getByRole('link', { name: /^Abrir Seu treino/ }).click();
  await expect(page).toHaveURL(/\/pratica\/treino$/);
});
