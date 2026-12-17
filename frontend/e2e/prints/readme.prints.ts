/**
 * As imagens do README e do site, tiradas da demo (docs/demo/biblioteca.json). Gravam direto em
 * `docs/assets/` (o site copia de lá ao publicar): rodar de novo depois de mudar a tela ou a
 * carga atualiza todas.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../../..');
const ASSETS = resolve(ROOT, 'docs/assets');

interface Fixture {
  now: string;
  search?: { query: string };
}
const fixture = JSON.parse(
  readFileSync(resolve(ROOT, 'docs/demo/biblioteca.json'), 'utf-8'),
) as Fixture;
// A música aberta nos prints do mixer, e o trecho que fica em loop.
const SONG = 'ST-008';
const SECTION = 'Refrão';
// Temporário (PR da #282): grava em docs/assets os prints de conferência da Mixagem.
const CONFERENCIA = process.env.PRINTS_SEM_CONFERENCIA === undefined;

test.beforeEach(async ({ page }) => {
  // O "agora" da carga: "ontem", "há 3 dias" saem sempre iguais.
  await page.clock.setFixedTime(new Date(fixture.now));
});

/** Espera a tela assentar (fontes, capas, ondas) e grava o print. */
async function shoot(page: Page, ...paths: string[]): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Um quadro a mais para o painel de LED desenhar.
  await page.waitForTimeout(500);
  for (const path of paths) await page.screenshot({ path, animations: 'disabled' });
}

async function sessionUrl(page: Page, code: string): Promise<string> {
  const response = await page.request.get('/api/sessions');
  const body = (await response.json()) as { items: { id: string; code: string }[] };
  const session = body.items.find((item) => item.code === code);
  if (!session) throw new Error(`${code} não está na demo`);
  return `/sessions/${session.id}`;
}

/**
 * Abre a música e põe o trecho em loop (o loop não é salvo, ADR 0022): no celular pelo "Ir para",
 * no PC pela lista da coluna de trechos. O toque vai ao começo e, com o cursor nele, liga o loop;
 * toca até o rótulo dizer que está em loop (no máximo 3 vezes, para não desligar sem querer).
 */
async function openSongInLoop(page: Page, isMobile: boolean): Promise<void> {
  await page.goto(await sessionUrl(page, SONG));
  await expect(page.getByRole('radiogroup', { name: 'Presets' })).toBeVisible();
  const key = page.getByRole('button', {
    name: new RegExp(
      isMobile ? `^(Ir para|Ouvir|Desligar o loop de) ${SECTION}( em loop)?, em ` : `^${SECTION}, `,
    ),
  });
  const looping = isMobile
    ? new RegExp(`^Desligar o loop de ${SECTION}, em `)
    : new RegExp(`^${SECTION}, .*em loop\\. Toque para desligar`);
  for (let tap = 0; tap < 3; tap += 1) {
    const label = (await key.getAttribute('aria-label')) ?? '';
    process.stdout.write(`[prints] ${label}\n`);
    if (looping.test(label)) break;
    await key.click();
    await page.waitForTimeout(300);
  }
  // No PC, se o toque não ligou o loop, o atalho L liga o loop do trecho do cursor.
  if (!isMobile && !looping.test((await key.getAttribute('aria-label')) ?? '')) {
    await page.keyboard.press('l');
  }
  await expect(key).toHaveAccessibleName(looping);
}

test.describe('celular', () => {
  test.skip(({ isMobile }) => !isMobile, 'só no celular');

  test('Biblioteca', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
    await shoot(page, resolve(ASSETS, 'celular-biblioteca.png'));
  });

  test('Adicionar', async ({ page }) => {
    await page.goto('/add');
    const search = page.getByRole('searchbox', { name: 'Buscar música' });
    await search.fill(fixture.search?.query ?? '');
    await search.press('Enter');
    const results = page.getByRole('list', { name: 'Resultados da busca' });
    await expect(results.locator('button[aria-pressed]')).toHaveCount(3);
    await search.blur();
    await shoot(page, resolve(ASSETS, 'celular-adicionar.png'));
  });

  // Sem loop (o loop tem o seu print na conferência da Mixagem, abaixo).
  test('Mixagem', async ({ page }) => {
    await page.goto(await sessionUrl(page, SONG));
    await page.getByRole('button', { name: 'Mixagem', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mixagem' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Outros' })).toBeInViewport({ ratio: 1 });
    await shoot(page, resolve(ASSETS, 'celular-ajustar.png'));
  });

  test('Mixer, Trechos e Treino', async ({ page }) => {
    await openSongInLoop(page, true);
    await shoot(page, resolve(ASSETS, 'celular-mixer.png'));

    await page.getByRole('button', { name: 'Trechos e loop' }).click();
    await expect(page.getByRole('heading', { name: 'Trechos' })).toBeVisible();
    await shoot(page, resolve(ASSETS, 'celular-trechos.png'));
    await page.goBack();

    await page.getByRole('button', { name: /^Treino\./ }).click();
    const training = page.getByRole('dialog', { name: 'Treino' });
    await expect(training).toBeVisible();
    // Treino em uso: 80% e subindo 2 BPM a cada volta do Refrão.
    await training.getByRole('button', { name: /^80 por cento/ }).click();
    await training.getByRole('button', { name: 'Subir 2 BPM a cada volta' }).click();
    await shoot(page, resolve(ASSETS, 'celular-treino.png'));
  });
});

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'só no desktop');

  test('Mixer', async ({ page }) => {
    await openSongInLoop(page, false);
    await shoot(page, resolve(ASSETS, 'mixer-desktop.png'));
  });

  test('Biblioteca', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
    await shoot(page, resolve(ASSETS, 'biblioteca-desktop.png'));
  });
});

/** O que a Mixagem mostra na tela (#282): faixas, polegares dos faders e nomes dos presets. */
interface MixingLayout {
  /** A lista dos stems rola por dentro (px a mais que a área). */
  stemsOverflow: number;
  /** A página rola (px a mais que a janela). */
  pageOverflow: number;
  /** Quanto a faixa Outros passa do topo do puxador do Treino. */
  underHandle: number;
  lanes: { stem: string; height: number; thumbOut: number }[];
  /** Os nomes cortados nas teclas dos presets. */
  cutNames: string[];
}

async function mixingLayout(page: Page): Promise<MixingLayout> {
  return page.evaluate(() => {
    const STROKE = 3;
    const lane = (name: string): HTMLElement => {
      const found = document.querySelector(`section[aria-label="${name}"]`);
      if (!(found instanceof HTMLElement)) throw new Error(`sem a faixa ${name}`);
      return found;
    };
    const sections = ['Voz', 'Bateria', 'Baixo', 'Outros'].map(lane);
    const scroller = lane('Voz').parentElement?.parentElement;
    const handle = [...document.querySelectorAll('button')].find((button) =>
      (button.getAttribute('aria-label') ?? '').startsWith('Treino'),
    );
    const outros = lane('Outros').getBoundingClientRect();
    const keys = document.querySelector('[role="radiogroup"][aria-label="Presets"]');
    const names = [...(keys?.querySelectorAll('[role="radio"] > span:last-child') ?? [])];
    return {
      stemsOverflow: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
      pageOverflow: document.documentElement.scrollHeight - window.innerHeight,
      underHandle: handle ? outros.bottom - handle.getBoundingClientRect().top : 0,
      lanes: sections.map((section) => {
        const box = section.getBoundingClientRect();
        const thumb = section.querySelector('[role="slider"] > span:last-child');
        const t = thumb?.getBoundingClientRect();
        const out = t
          ? Math.max(box.top + STROKE - t.top, t.bottom - (box.bottom - STROKE), 0)
          : Number.NaN;
        return {
          stem: section.getAttribute('aria-label') ?? '',
          height: Math.round(box.height * 10) / 10,
          thumbOut: Math.round(out * 10) / 10,
        };
      }),
      cutNames: names
        .filter(
          (name) =>
            name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1,
        )
        .map((name) => name.textContent),
    };
  });
}

// Os tamanhos de celular em pé da #282: o mínimo do design, a referência, o Pixel 7 do Playwright
// e um Android grande (o do Arthur, como app instalado).
const MIXING_SIZES = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 412, height: 839 },
  { width: 412, height: 915 },
];

test.describe('Mixagem nos tamanhos de celular (#282)', () => {
  test.skip(({ isMobile }) => !isMobile, 'só no celular');

  for (const loop of [false, true]) {
    test(loop ? 'com loop' : 'sem loop', async ({ page }) => {
      for (const size of MIXING_SIZES) {
        const label = `${String(size.width)}×${String(size.height)} ${loop ? 'com loop' : 'sem loop'}`;
        await page.setViewportSize(size);
        if (loop) await openSongInLoop(page, true);
        else await page.goto(await sessionUrl(page, SONG));
        // A tecla "Sem bateria" ativa, como na issue.
        await page.getByRole('radio', { name: /^Sem bateria/ }).click();
        await page.getByRole('button', { name: 'Mixagem', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Mixagem' })).toBeVisible();
        await page.waitForTimeout(500);
        const layout = await mixingLayout(page);
        process.stdout.write(`[mixagem] ${label} ${JSON.stringify(layout)}\n`);
        if (CONFERENCIA) {
          const name = `conferencia-mixagem-${String(size.width)}x${String(size.height)}-${loop ? 'loop' : 'sem-loop'}.png`;
          await shoot(page, resolve(ASSETS, name));
        }
        expect.soft(layout.pageOverflow, `${label}: a página rola`).toBeLessThanOrEqual(1);
        expect
          .soft(layout.stemsOverflow, `${label}: a lista dos stems rola`)
          .toBeLessThanOrEqual(1);
        expect.soft(layout.underHandle, `${label}: Outros sob o Treino`).toBeLessThanOrEqual(0.5);
        for (const lane of layout.lanes) {
          expect
            .soft(lane.thumbOut, `${label}: polegar de ${lane.stem} fora da faixa`)
            .toBeLessThanOrEqual(0.5);
        }
        expect.soft(layout.cutNames, `${label}: nomes cortados`).toEqual([]);
      }
    });
  }
});
