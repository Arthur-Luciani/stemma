/**
 * O preparo da bateria ponta a ponta (#332): o app e o PC de verdade, com uma TD-07 simulada no Web
 * Bluetooth do navegador.
 */
import { expect, test } from './fixtures';
import { isDesktop } from './flow';
import { installFakeTd07 } from './td07';

test('conectar a bateria prepara o kit da Prática, e sair volta ao de antes', async ({ page }) => {
  test.skip(isDesktop(page), 'a bateria conecta no celular');
  await page.addInitScript(installFakeTd07);
  await page.goto('/pratica/16?ajustes=1');
  const sheet = page.getByRole('dialog', { name: 'Ajustes' });
  await sheet.getByRole('button', { name: 'Conectar pelo Bluetooth' }).click();
  await expect(sheet.getByText('Conectada: TD-07, pelo Bluetooth.')).toBeVisible();

  // Os sons primeiro, o kit por último: chegou ao 50, está tudo certo.
  await expect.poll(() => page.evaluate(() => window.td07.kit)).toBe(50);
  expect(await page.evaluate(() => Object.values(window.td07.timbres))).toEqual([137, 134]);

  await sheet.getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('button', { name: 'Voltar aos rudimentos' }).click();
  await expect(page.getByRole('searchbox', { name: 'Buscar rudimento' })).toBeVisible();
  expect(await page.evaluate(() => window.td07.kit)).toBe(50);

  await page.getByRole('link', { name: 'Músicas' }).click();
  await expect.poll(() => page.evaluate(() => window.td07.kit)).toBe(12);
});
