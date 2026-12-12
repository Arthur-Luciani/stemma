/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* As alturas da Mixagem em pé (R19, #129 PR 4). O jsdom não faz layout: aqui ficam os cortes
   no CSS; a página sem rolar em 844, 760 e 690 px é conferida no Playwright. */

const read = (name: string) =>
  readFileSync(join(__dirname, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** O bloco de uma `@media (max-height: Npx)`, até o fim dele. */
function mediaBlock(css: string, px: number): string {
  const start = css.indexOf(`@media (max-height: ${String(px)}px)`);
  if (start < 0) return '';
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') depth -= 1;
    if (depth === 0) return css.slice(start, i + 1);
  }
  return css.slice(start);
}

describe('Mixagem: cortes de altura, sem a página rolar', () => {
  const simple = read('SimpleMixer.module.css');

  it('a tela ocupa a altura da janela e não rola', () => {
    expect(simple).toMatch(/\.screen\s*\{[^}]*height:\s*calc\(100dvh[^}]*overflow:\s*hidden/);
  });

  it('abaixo de 840 px: transporte compacto (56) e teclas de 72/48', () => {
    const block = mediaBlock(simple, 839);
    expect(block).toContain('--transport-h: 56px');
    expect(block).toContain('--transport-skip: 64px');
    expect(block).toContain('--key-h: 72px');
    expect(block).toContain('--key-h-mixing: 48px');
  });

  it('abaixo de 780 px: onda de 6 linhas', () => {
    expect(read('SimpleMixer.tsx')).toContain("'(max-height: 779px)'");
  });

  it('com loop, a linha "Em loop" abre só na Mixagem e o visor cresce 40 px (44 − 4)', () => {
    expect(simple).toMatch(
      /\.loopLine,\s*\.clickLine\s*\{[^}]*height:\s*0;[^}]*margin-top:\s*-10px/,
    );
    expect(simple).toMatch(
      /\[data-view='mixagem'\] \.loopLine,\s*\[data-view='mixagem'\] \.clickLine\s*\{[^}]*height:\s*var\(--touch-min\);[^}]*margin-top:\s*-4px/,
    );
  });

  it('com o clique ligado a faixa Clique (46 px) substitui a linha do loop e o jogo fica compacto', () => {
    expect(simple).toMatch(/\[data-view='mixagem'\] \.clickLine\s*\{[^}]*height:\s*46px/);
    expect(simple).toMatch(/\[data-view='mixagem'\]\[data-click\]\s*\{[^}]*--key-h-mixing:\s*48px/);
  });

  it('as faixas dos stems ajustam a altura à área (76–92 px), em vez de fixar 82/92 (#229)', () => {
    expect(simple).toMatch(/\.stems\s*\{[^}]*container-type:\s*size/);
    expect(simple).toMatch(
      /\.stems > div\s*\{[^}]*--lane-h:\s*clamp\(76px,\s*calc\(\(100cqh - 3 \* 4px - 6px\) \/ 4\),\s*92px\)/,
    );
  });

  it('abaixo de 780 px: teclas de 44 e transporte de 52, com o puxador de 44 px a mais (#229)', () => {
    // Depois do bloco de 840 px (mesma especificidade): senão a regra de 56 vence.
    const last = simple.lastIndexOf('@media (max-height: 779px)');
    expect(last).toBeGreaterThan(simple.indexOf('@media (max-height: 839px)'));
    const block = simple.slice(last);
    expect(block).toContain('--key-h-mixing: 44px');
    expect(block).toContain('--transport-h: 52px');
    expect(block).toContain('--transport-skip: 60px');
  });

  it('a lista dos stems rola por dentro só quando as faixas não cabem; a última corta o que passa dela', () => {
    expect(simple).toMatch(/\[data-view='mixagem'\] \.stems\s*\{[^}]*overflow-y:\s*auto/);
    expect(simple).toMatch(/\.stems > div > section:last-child\s*\{[^}]*overflow:\s*clip/);
  });
});

describe('Puxador do Treino (#229): faixa de 44 px logo acima do transporte', () => {
  const handle = read('../training/TrainingHandle.module.css');

  it('tem o alvo de toque do design system e a alça de 44×5', () => {
    expect(handle).toMatch(/\.handle\s*\{[^}]*height:\s*var\(--touch-min\)/);
    expect(handle).toMatch(/\.bar\s*\{[^}]*width:\s*44px;[^}]*height:\s*5px/);
  });

  it('o transporte encosta nele (sem folga em cima) e o puxador não tem cor solta', () => {
    expect(read('SimpleMixer.module.css')).toMatch(/\.transport\s*\{[^}]*padding:\s*0 var/);
    expect(handle).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
