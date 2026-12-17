/**
 * Base dos testes E2E: o teste falha com erro no console ou na página, e o navegador não sai do
 * app (nada de rede externa). As fontes do Google viram respostas vazias: o layout não depende
 * delas e os ícones são texto com `aria-hidden`.
 */
import { expect, test as base, type Page } from '@playwright/test';

const APP_ORIGIN = 'http://127.0.0.1:8011';
const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);
// 404 esperados: os peaks de origem só existem durante o processamento (são pedidos de novo até
// chegar, ADR 0026) e os dos stems só depois de a sessão ficar pronta; e o painel da capa em LED
// (#68) não existe numa música sem capa, como as do pipeline falso.
const EXPECTED_404 = /\/api\/sessions\/[^/]+\/(peaks\/|cover\.json$)/;
// O Chromium aborta a View Transition quando a viewport muda no meio (no celular, a barra do
// navegador). O roteador não trata a promessa rejeitada; nada quebra na tela.
const ABORTED_TRANSITION = /^Transition was aborted because of invalid state/;

export const test = base.extend<{ page: Page }>({
  page: async ({ page }, provide, testInfo) => {
    const problems: string[] = [];
    // Tudo o que a página disse, para o log do CI quando o teste falha.
    const transcript: string[] = [];

    await page.route(
      (url) => url.origin !== APP_ORIGIN,
      async (route) => {
        const url = new URL(route.request().url());
        if (FONT_HOSTS.has(url.hostname)) {
          const css = url.hostname === 'fonts.googleapis.com';
          await route.fulfill({
            status: 200,
            contentType: css ? 'text/css' : 'font/woff2',
            body: '',
          });
          return;
        }
        problems.push(`rede externa: ${url.href}`);
        await route.abort('blockedbyclient');
      },
    );
    page.on('pageerror', (error) => {
      transcript.push(`[pageerror] ${error.message}`);
      if (!ABORTED_TRANSITION.test(error.message))
        problems.push(`erro na página: ${error.message}`);
    });
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) transcript.push(`[navegou] ${frame.url()}`);
    });
    page.on('console', (message) => {
      transcript.push(`[${message.type()}] ${message.text()}`);
      if (message.type() !== 'error') return;
      const where = message.location().url;
      if (message.text().startsWith('Failed to load resource') && EXPECTED_404.test(where)) return;
      problems.push(`console.error: ${message.text()} (${where})`);
    });

    await provide(page);

    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('console', { body: transcript.join('\n'), contentType: 'text/plain' });
      console.log(`--- console de ${testInfo.titlePath.join(' › ')}\n${transcript.join('\n')}`);
    }

    expect(problems, 'erros no console, na página ou rede externa').toEqual([]);
  },
});

export { expect };

/** Título único por teste: o backend é um só para a rodada toda. */
export function uniqueTitle(base: string): string {
  return `${base} ${Date.now().toString(36)}`;
}
