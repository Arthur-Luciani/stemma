/**
 * Resultado da tentativa (#296): as quatro análises cabem sem rolar nas telas de referência do
 * celular (390×844 do design, 360×740 pequena e 412×915 do Arthur). As tentativas são guardadas
 * pela API com batidas sintéticas e analisadas pelo backend de verdade.
 */
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { isDesktop, saveAttempt, type Rud } from './flow';

const SCREENS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 412, height: 915 },
];

async function measure(page: Page) {
  return page.evaluate(() => {
    const doc = document.scrollingElement ?? document.documentElement;
    const panes = document.querySelector('[role="tabpanel"]');
    const page = document.querySelector('main > div');
    const tabs = document.querySelector('nav[aria-label="Seções"]');
    const foot = [...document.querySelectorAll('button')].find((b) =>
      /^(Subir|Descer) para/.test(b.textContent),
    );
    return {
      docScroll: doc.scrollHeight,
      inner: window.innerHeight,
      pageOverflow: page ? page.scrollHeight - page.clientHeight : -1,
      panesOverflow: panes ? panes.scrollHeight - panes.clientHeight : -1,
      density: panes?.getAttribute('data-density') ?? '',
      footBottom: foot?.getBoundingClientRect().bottom ?? -1,
      tabsTop: tabs?.getBoundingClientRect().top ?? -1,
    };
  });
}

test('as análises do resultado cabem sem rolar nas três telas do celular', async ({
  page,
  request,
}) => {
  test.skip(isDesktop(page), 'a tela sem rolagem é a do celular');
  const list = await request.get('/api/practice/rudiments');
  const rudiments = ((await list.json()) as { items: Rud[] }).items;
  // Paradiddle (semicolcheias), Seventeen Stroke Roll (fusas), Flam (uma nota por tempo) e Double
  // Ratamacue (9 casas por tempo), limpa e não limpa.
  const cases: { n: number; bad: boolean; id: string }[] = [];
  for (const n of [16, 15, 20, 39]) {
    const rud = rudiments.find((r) => r.n === n);
    if (!rud) throw new Error(`sem o rudimento ${String(n)}`);
    for (const bad of [false, true])
      cases.push({ n, bad, id: await saveAttempt(request, rud, 80, bad) });
  }
  for (const size of SCREENS) {
    await page.setViewportSize(size);
    for (const c of cases) {
      for (const tab of ['tempo', 'maos', 'dinamica', 'notas']) {
        await page.goto(`/pratica/${String(c.n)}/tentativas/${c.id}?aba=${tab}`);
        await expect(page.getByRole('tablist', { name: 'Análises' })).toBeVisible();
        await expect(page.getByRole('tabpanel')).toBeVisible();
        const m = await measure(page);
        console.log(
          `${String(size.width)}×${String(size.height)} nº ${String(c.n)} ${c.bad ? 'não limpa' : 'limpa'} ${tab}:`,
          m,
        );
        expect(m.docScroll, 'a página não rola').toBeLessThanOrEqual(m.inner);
        expect(m.pageOverflow, 'nada transborda da tela').toBeLessThanOrEqual(0);
        expect(m.panesOverflow, 'a análise não rola').toBeLessThanOrEqual(1);
        expect(m.footBottom, 'o pé fica acima das abas').toBeLessThanOrEqual(m.tabsTop);
      }
    }
  }
});

test('tocar numa casa de Notas abre o compasso, e as abas trocam pela URL', async ({
  page,
  request,
}) => {
  const list = await request.get('/api/practice/rudiments');
  const rud = ((await list.json()) as { items: Rud[] }).items.find((r) => r.n === 16);
  if (!rud) throw new Error('sem o Single Paradiddle');
  const id = await saveAttempt(request, rud, 80, true);
  await page.goto(`/pratica/16/tentativas/${id}`);
  await expect(page.getByText('Não limpa')).toBeVisible();
  await page.getByRole('tab', { name: 'Notas' }).click();
  await expect(page).toHaveURL(/aba=notas/);
  await page.getByRole('button', { name: /^Compasso 2:/ }).click();
  await expect(
    page.getByRole('img', { name: 'Compasso 2: força e atraso de cada nota' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Tocar de novo' }).click();
  await expect(page).toHaveURL(/\/pratica\/16\?bpm=80$/);
});
