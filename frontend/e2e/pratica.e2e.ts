/**
 * Prática (#292): a lista dos 40 rudimentos e a tela de praticar, que cabe sem rolar nas três
 * telas de referência do celular (390×844 do design, 360×740 pequena e 412×915 do Arthur).
 */
import { expect, test } from './fixtures';
import { isDesktop } from './flow';

const SCREENS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 412, height: 915 },
];

// Paradiddle (semicolcheias), Seventeen Stroke Roll (fusas, ciclo de 6 tempos), Flam (uma nota
// por tempo) e Double Ratamacue (9 casas por tempo, a linha mais cheia).
const RUDIMENTS = [16, 15, 20, 39];

async function measure(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const doc = document.scrollingElement ?? document.documentElement;
    const rect = (el: Element | null) => el?.getBoundingClientRect() ?? null;
    const play = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Tocar');
    const tabs = document.querySelector('nav[aria-label="Seções"]');
    const sequence = document.querySelector('[role="img"][aria-label^="Sequência"]');
    const page = document.querySelector('main > div');
    return {
      docScroll: doc.scrollHeight,
      inner: window.innerHeight,
      pageOverflow: page ? page.scrollHeight - page.clientHeight : -1,
      playBottom: rect(play ?? null)?.bottom ?? -1,
      tabsTop: rect(tabs)?.top ?? -1,
      rows: sequence?.children.length ?? 0,
    };
  });
}

test('praticar cabe sem rolar nas três telas do celular', async ({ page }) => {
  test.skip(isDesktop(page), 'a tela sem rolagem é a do celular');
  for (const size of SCREENS) {
    await page.setViewportSize(size);
    for (const n of RUDIMENTS) {
      await page.goto(`/pratica/${String(n)}`);
      await expect(page.getByRole('button', { name: 'Tocar', exact: true })).toBeVisible();
      await expect(page.getByRole('img', { name: /^Sequência / })).toBeVisible();
      const m = await measure(page);
      console.log(`${String(size.width)}×${String(size.height)} nº ${String(n)}:`, m);
      expect(m.docScroll, 'a página não rola').toBeLessThanOrEqual(m.inner);
      expect(m.pageOverflow, 'nada transborda da tela de praticar').toBeLessThanOrEqual(0);
      expect(m.playBottom, 'o Tocar fica acima das abas').toBeLessThanOrEqual(m.tabsTop);
      expect(m.rows, 'ao menos duas linhas da sequência').toBeGreaterThanOrEqual(2);
    }
  }

  // A duração "só nesta" põe uma linha embaixo do cartão: a sequência cede, a tela não rola.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/pratica/16');
  await page.getByRole('button', { name: /Andamento em destaque/ }).click();
  await page.getByRole('button', { name: /^8/ }).click();
  await expect(page.getByText('Duração só nesta vez. Padrão: 4 compassos')).toBeVisible();
  const m = await measure(page);
  console.log('360×740 com a duração só nesta:', m);
  expect(m.docScroll).toBeLessThanOrEqual(m.inner);
  expect(m.pageOverflow).toBeLessThanOrEqual(0);
  expect(m.rows).toBeGreaterThanOrEqual(1);

  // Os Ajustes abrem com URL e o back fecha. Sem bateria, a linha da entrada diz o porquê (#294).
  await page.getByRole('button', { name: /^MIDI.*Ajustes$/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Ajustes' });
  await expect(sheet.getByRole('table', { name: 'O que cada entrada mede' })).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
});

test('a lista dos rudimentos busca e abre a tela de praticar', async ({ page }) => {
  await page.goto('/pratica');
  await expect(page.getByRole('link', { name: /^Single Paradiddle-Diddle/ })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Buscar rudimento' }).fill('flam tap');
  await expect(page.getByRole('link', { name: /^Single Paradiddle/ })).toHaveCount(0);
  await page
    .getByRole('link', { name: /^Flam Tap/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Flam Tap' })).toBeVisible();
  await expect(page).toHaveURL(/\/pratica\/22$/);
});
