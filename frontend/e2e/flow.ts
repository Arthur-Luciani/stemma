/** Passos comuns aos testes, nos dois layouts (desktop ≥ 900×600, o resto é celular). */
import { expect, type Page } from '@playwright/test';

export function isDesktop(page: Page): boolean {
  const size = page.viewportSize();
  return size !== null && size.width >= 900 && size.height >= 600;
}

/**
 * Da Biblioteca até a música na fila: busca falsa, primeiro resultado, confere artista e título
 * e Separar.
 * Devolve o id da sessão (a URL depois do Separar).
 */
export async function addSong(page: Page, artist: string, title: string): Promise<string> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
  await page.getByRole('link', { name: 'Adicionar', exact: true }).click();

  const search = page.getByRole('searchbox', { name: 'Buscar música' });
  await search.fill(`${artist} - ${title}`);
  await search.press('Enter');
  const results = page.getByRole('list', { name: 'Resultados da busca' });
  await expect(results.locator('button[aria-pressed]')).toHaveCount(3);

  // No desktop o primeiro resultado já vem escolhido e o formulário fica ao lado; no celular,
  // escolher abre a folha de confirmação.
  const first = results.locator('button[aria-pressed]').first();
  if (!isDesktop(page)) await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  const form = page.getByRole('dialog', {
    name: isDesktop(page) ? 'Adicionar música' : 'Confirme artista e título',
  });
  // A busca "Artista - Título" já preenche os dois (o título com `[falha]` faz o job falhar).
  await expect(form.getByRole('combobox', { name: 'Artista' })).toHaveValue(artist);
  await expect(form.getByRole('textbox', { name: 'Título' })).toHaveValue(title);
  await form.getByRole('button', { name: 'Separar', exact: true }).click();

  await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split('/').pop();
  if (!id) throw new Error('sem id da sessão na URL');
  return id;
}
