// TEMPORÁRIO: medidas da Mixagem em vários tamanhos de tela (sai antes do merge).
/* eslint-disable @typescript-eslint/restrict-template-expressions, @typescript-eslint/no-unnecessary-condition */
import { expect, test } from '@playwright/test';

test('medidas da Mixagem', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'só no celular');
  const res = await page.request.get('/api/sessions');
  const body = (await res.json()) as { items: { id: string; code: string }[] };
  const id = body.items.find((i) => i.code === 'ST-008')?.id;
  await page.goto(`/sessions/${id}?view=mixagem`);
  await expect(page.getByRole('radiogroup', { name: 'Presets' })).toBeVisible();
  for (const [w, h] of [
    [390, 844],
    [412, 839],
    [412, 870],
    [412, 892],
    [412, 915],
    [360, 780],
    [360, 740],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const r = (el: Element | null) => {
        if (!el) return 'x';
        const b = el.getBoundingClientRect();
        return `${Math.round(b.top)}-${Math.round(b.bottom)}`;
      };
      const voz = document.querySelector('section[aria-label="Voz"]');
      const outros = document.querySelector('section[aria-label="Outros"]');
      const box = voz?.parentElement?.parentElement;
      const keys = [
        ...document.querySelectorAll('[role="radiogroup"][aria-label="Presets"] [role="radio"]'),
      ];
      const cut = keys.map((k) => {
        const spans = [...k.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1);
        return `${k.textContent?.trim()}:${spans.length ? 'CORTA' : 'ok'}(${Math.round(k.getBoundingClientRect().width)}x${Math.round(k.getBoundingClientRect().height)})`;
      });
      const handle = [...document.querySelectorAll('button')].find((b) =>
        /^Treino/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
      );
      return [
        `voz ${r(voz)}`,
        `outros ${r(outros)}`,
        `area ${r(box ?? null)} scroll=${box ? box.scrollHeight - box.clientHeight : '?'}`,
        `treino ${r(handle ?? null)}`,
        `doc scroll=${document.documentElement.scrollHeight - innerHeight}`,
        cut.join(' | '),
      ].join('  ');
    });
    process.stdout.write(`[diag] ${w}x${h}  ${m}\n`);
  }
});
