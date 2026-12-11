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

  it('abaixo de 780 px: onda de 6 linhas e stems de 82 px', () => {
    expect(read('SimpleMixer.tsx')).toContain("'(max-height: 779px)'");
    expect(mediaBlock(read('MixLane.module.css'), 779)).toContain('--lane-h: 82px');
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

  it('abaixo de 700 px: só a lista dos stems rola, por dentro', () => {
    expect(simple).toMatch(/\[data-view='mixagem'\] \.stems\s*\{[^}]*overflow-y:\s*auto/);
  });
});
