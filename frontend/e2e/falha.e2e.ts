/**
 * Falha (#38): título com `[falha]` faz o pipeline falso falhar na separação. Tentar de novo volta
 * para a fila (e falha de novo); Descartar apaga a música e volta para a Biblioteca.
 */
import { expect, test, uniqueTitle } from './fixtures';
import { addSong } from './flow';

const FAILURE = 'Falha simulada pelo pipeline falso.';

test('falha, tenta de novo e descarta', async ({ page }) => {
  const title = uniqueTitle('Quebra [falha]');
  await addSong(page, 'Banda E2E', title);
  const main = page.getByRole('main');
  const failure = main.getByRole('alert').filter({ hasText: FAILURE });

  await expect(failure).toBeVisible({ timeout: 30_000 });
  await main.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(failure).toBeHidden();
  await expect(failure).toBeVisible({ timeout: 30_000 });

  await main.getByRole('button', { name: 'Descartar', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: `Excluir “${title}”?` });
  await confirm.getByRole('button', { name: 'Excluir', exact: true }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});
