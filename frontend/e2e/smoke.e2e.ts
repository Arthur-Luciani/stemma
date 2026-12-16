/**
 * Caminho feliz (#38): Adicionar → Separar → acompanhar até "Pronta" pelo `/ws` → mixer (tocar,
 * silenciar, loop de um trecho) → exportar e baixar. Confere a UI e o estado do engine, não o som.
 */
import { expect, test, uniqueTitle } from './fixtures';
import { addSong, isDesktop } from './flow';

const READY = 'Voz, bateria, baixo e outros separados.';

test('separa, mixa, faz loop e exporta', async ({ page }) => {
  const title = uniqueTitle('Teste');
  await addSong(page, 'Banda E2E', title);
  const main = page.getByRole('main');

  // O progresso chega pelo `/ws`: a tela sai da fila e para em "Pronta" sozinha.
  await expect(main.getByRole('status').filter({ hasText: READY })).toBeVisible({
    timeout: 30_000,
  });
  await main.getByRole('button', { name: 'Abrir mixer' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Presets' })).toBeVisible();

  // Tocar: o engine toca (o estado sai na Media Session).
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.mediaSession.playbackState))
    .toBe('playing');
  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.mediaSession.playbackState)).toBe('paused');

  // Silenciar a voz. No celular as faixas ficam na visão Mixagem.
  if (isDesktop(page)) {
    const mute = page.getByRole('region', { name: 'Voz' }).getByRole('button', {
      name: 'Silenciar Voz',
    });
    await mute.click();
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
  } else {
    await page.getByRole('button', { name: 'Mixagem', exact: true }).click();
    const mute = page.getByRole('button', { name: 'Silenciar Voz' });
    await mute.click();
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Voltar para o mixer' }).click();
  }

  // Exportar em MP3 e baixar o arquivo.
  if (isDesktop(page)) {
    await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  } else {
    await page.getByRole('button', { name: 'Mais ações' }).click();
    await page.getByRole('button', { name: 'Exportar mixagem' }).click();
  }
  const exportDialog = page.getByRole('dialog', { name: 'Exportar mixagem' });
  await exportDialog.getByRole('button', { name: 'Exportar MP3 320' }).click();
  const link = exportDialog.getByRole('link', { name: /^Baixar / }).first();
  await expect(link).toBeVisible({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  expect(download.suggestedFilename()).toMatch(/\.mp3$/);
  expect(await download.failure()).toBeNull();
  await page.keyboard.press('Escape');
  await expect(exportDialog).toBeHidden();

  // Um trecho de ~0,6 s no começo e o loop ligado nele.
  if (!isDesktop(page)) {
    await page.getByRole('button', { name: 'Trechos e loop' }).click();
  }
  await page.getByRole('button', { name: 'Gravar o começo de um trecho novo no cursor' }).click();
  const forward = page.getByRole('button', { name: /^Avançar o cursor 0,1 segundo/ });
  for (let i = 0; i < 6; i += 1) await forward.click();
  await page
    .getByRole('button', { name: 'Gravar o fim do trecho novo no cursor e dar o nome' })
    .click();
  const nameDialog = page.getByRole('dialog', { name: 'Nome do trecho' });
  await nameDialog.getByRole('button', { name: 'Salvar trecho' }).click();
  await expect(nameDialog).toBeHidden();

  const section = page.getByRole('button', { name: /^Trecho 1, / });
  await expect(section).toHaveAttribute('aria-pressed', 'false');
  // Um toque leva o cursor ao trecho e o seguinte liga o loop (só um, se o cursor já está nele).
  await expect(async () => {
    if ((await section.getAttribute('aria-pressed')) !== 'true') await section.click();
    await expect(section).toHaveAttribute('aria-pressed', 'true', { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(section).toHaveAccessibleName(/em loop/);
});
