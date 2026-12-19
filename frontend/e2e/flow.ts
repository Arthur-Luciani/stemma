/** Passos comuns aos testes, nos dois layouts (desktop ≥ 900×600, o resto é celular). */
import { expect, type APIRequestContext, type Page } from '@playwright/test';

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

// ---------------------------------------------------------------- Prática (#296, #297)

interface Nota {
  pos: number;
  mao: 'R' | 'L';
  acento: boolean;
  enfeite: { mao: string; n: number } | null;
}
export interface Rud {
  n: number;
  grade: number;
  tempos: number;
  notas: Nota[];
}

/**
 * Uma tentativa de 4 compassos com batidas sintéticas. `bad`: a 4ª nota do ciclo chega 34 ms
 * atrasada e um acento a cada três sai fraco, para o motivo ocupar mais de uma linha.
 */
export async function saveAttempt(request: APIRequestContext, rud: Rud, bpm: number, bad: boolean) {
  const beat = 60000 / bpm;
  const hits: { t: number; forca: number; peca: string }[] = [];
  let k = 0;
  for (let r = 0; r * rud.tempos < 16; r++) {
    for (const [i, n] of rud.notas.entries()) {
      const beats = r * rud.tempos + n.pos / rud.grade;
      if (beats >= 16) break;
      const late = bad && i === Math.min(3, rud.notas.length - 1) ? 34 : 0;
      const t = beats * beat + late + 4 * Math.sin(k * 1.7);
      const weak = bad && n.acento && r % 3 === 0;
      hits.push({ t, forca: n.acento && !weak ? 0.9 : 0.4, peca: 'caixa' });
      for (let g = 0; g < (n.enfeite?.n ?? 0); g++)
        hits.push({ t: t - 25 - 8 * g, forca: 0.2, peca: 'caixa' });
      k++;
    }
  }
  const res = await request.post('/api/practice/attempts', {
    data: {
      rudiment: rud.n,
      bpm,
      input: 'midi',
      bars_requested: 4,
      bars_played: 4,
      played_ms: 16 * beat,
      t0_ms: 0,
      latency_ms: 10,
      hits,
    },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}
