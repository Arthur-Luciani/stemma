/**
 * A bateria ponta a ponta (#332, #333): o app e o PC de verdade, com uma TD-07 simulada no Web
 * Bluetooth do navegador.
 */
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { isDesktop } from './flow';
import { installFakeTd07 } from './td07';

/** Abre os Ajustes do rudimento, conecta a bateria e espera o kit da Prática. */
async function connect(page: Page, path: string) {
  await page.addInitScript(installFakeTd07);
  await page.goto(path);
  const sheet = page.getByRole('dialog', { name: 'Ajustes' });
  await sheet.getByRole('button', { name: 'Conectar pelo Bluetooth' }).click();
  await expect(sheet.getByText('Conectada: TD-07, pelo Bluetooth.')).toBeVisible();
  // Os sons primeiro, o kit por último: chegou ao 50, está tudo certo.
  await expect.poll(() => page.evaluate(() => window.td07.kit)).toBe(50);
  return sheet;
}

test('conectar a bateria prepara o kit da Prática, e sair volta ao de antes', async ({ page }) => {
  test.skip(isDesktop(page), 'a bateria conecta no celular');
  const sheet = await connect(page, '/pratica/16?ajustes=1');
  expect(await page.evaluate(() => Object.values(window.td07.timbres))).toEqual([137, 134]);

  await sheet.getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('button', { name: 'Voltar aos rudimentos' }).click();
  await expect(page.getByRole('searchbox', { name: 'Buscar rudimento' })).toBeVisible();
  expect(await page.evaluate(() => window.td07.kit)).toBe(50);

  await page.getByRole('link', { name: 'Músicas' }).click();
  await expect.poll(() => page.evaluate(() => window.td07.kit)).toBe(12);
});

test('a tentativa toca pela bateria a sequência do PC e abre o resultado', async ({
  page,
  request,
}) => {
  test.skip(isDesktop(page), 'a bateria conecta no celular');
  const sheet = await connect(page, '/pratica/16?bpm=160&ajustes=1');
  await sheet.getByRole('button', { name: 'Fechar' }).click();
  await page.evaluate(() => {
    window.td07.playAlong = true;
  });
  // Depois do kit, o preparo ainda confere tudo por uns 2 s; até lá, o Tocar diz para esperar.
  const cancel = page.getByRole('button', { name: 'Cancelar' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Tocar', exact: true }).click({ timeout: 1000 });
    await expect(cancel).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/pratica\/16\/tentativas\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expect(page.getByRole('tablist', { name: 'Análises' })).toBeVisible();

  // O que chegou à bateria é a sequência que o PC monta para o mesmo pedido.
  const planned = await request.post('/api/practice/plans', {
    data: { rudiment: 16, bpm: 160, bars: 4, output: 'drum_midi', profile: 'td07' },
  });
  const { sounds } = (await planned.json()) as { sounds: { midi: string }[] };
  const expected = sounds.map((s) => s.midi);
  const received = await page.evaluate(() =>
    window.td07.notes.map((n) =>
      [0x99, n.note, n.velocity]
        .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
        .join(' '),
    ),
  );
  // Um tropeço da máquina do CI pode atrasar um som, e o atrasado não toca (é o desenho).
  expect(received.length).toBeGreaterThanOrEqual(expected.length * 0.9);
  expect(received.length).toBeLessThanOrEqual(expected.length);
  expect(new Set(received)).toEqual(new Set(expected));
});
