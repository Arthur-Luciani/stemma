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

export interface Rud {
  n: number;
  notes: unknown[];
}
interface Plan {
  plan_id: string;
  sounds: { t_ms: number; kind: string; count_in: boolean }[];
  notes: { t_ms: number; accent: boolean }[];
}

/** Uma batida na caixa, como a TD-07 a manda (nota 38), com a força de 0 a 1. */
const snare = (perf_ms: number, force: number) => ({
  perf_ms,
  midi: `99 26 ${Math.round(force * 127)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()}`,
});

/**
 * Uma tentativa de 4 compassos pela bateria, com batidas sintéticas em cima da sequência que o PC
 * montou. `bad`: a 4ª nota do ciclo chega 34 ms atrasada e um acento a cada três sai fraco, para o
 * motivo ocupar mais de uma linha.
 */
export async function saveAttempt(request: APIRequestContext, rud: Rud, bpm: number, bad: boolean) {
  const planned = await request.post('/api/practice/plans', {
    data: { rudiment: rud.n, bpm, bars: 4, output: 'drum_midi', profile: 'td07' },
  });
  expect(planned.ok()).toBe(true);
  const plan = (await planned.json()) as Plan;
  // O `performance.now()` do celular não começa no zero.
  const t0 = 10_000;
  const cycle = rud.notes.length;
  const hits = plan.notes.map((note, k) => {
    const late = bad && k % cycle === Math.min(3, cycle - 1) ? 34 : 0;
    const weak = bad && note.accent && Math.floor(k / cycle) % 3 === 0;
    return snare(t0 + note.t_ms + late + 4 * Math.sin(k * 1.7), note.accent && !weak ? 0.9 : 0.4);
  });
  for (const s of plan.sounds)
    if (s.kind === 'grace' && !s.count_in) hits.push(snare(t0 + s.t_ms, 0.2));
  const res = await request.post('/api/practice/attempts', {
    data: {
      plan_id: plan.plan_id,
      input: 'midi',
      output: 'drum_midi',
      profile: 'td07',
      played_ms: (16 * 60_000) / bpm,
      t0_perf_ms: t0,
      sent: plan.sounds.map((s, i) => ({
        i,
        planned_ms: t0 + s.t_ms,
        called_ms: t0 + s.t_ms,
        done_ms: t0 + s.t_ms + 12,
      })),
      hits,
    },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}
