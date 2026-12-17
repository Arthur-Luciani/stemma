/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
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

  it('abaixo de 840 px: teclas de 72/48, e o transporte não muda (#244)', () => {
    const block = mediaBlock(simple, 839);
    expect(block).not.toContain('--transport');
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
    // As teclas do clique valem na Mixagem e nos Trechos (#247).
    expect(simple).toMatch(
      /\[data-compact\]\[data-click\],\s*\[data-view='mixagem'\]\[data-loop\]\s*\{[^}]*--key-h-mixing:\s*48px/,
    );
  });

  it('com o loop ligado na Mixagem as teclas baixam a 48 px, como com o clique (#282)', () => {
    expect(read('SimpleMixer.tsx')).toContain('data-loop=');
    expect(simple).toMatch(/\[data-view='mixagem'\]\[data-loop\] \.keys/);
  });

  it('nas teclas de 48 px e abaixo de 400 px de largura o nome tem até duas linhas (#282)', () => {
    expect(mediaBlock(simple, 839)).toMatch(/--preset-name-lines:\s*2;/);
    const narrow = simple.slice(simple.indexOf('@media (max-width: 399px)') + 1);
    expect(narrow).toMatch(/^[^@]*--preset-key-dir:\s*row;[^@]*--preset-name-lines:\s*2;/);
  });

  it('as faixas dos stems ajustam a altura à área (72–92 px), em vez de fixar 82/92 (#229, #282)', () => {
    expect(simple).toMatch(/\.stems\s*\{[^}]*container-type:\s*size/);
    expect(simple).toMatch(
      /\.stems > div\s*\{[^}]*--lane-h:\s*clamp\(72px,\s*calc\(\(100cqh - 3 \* 4px - 6px\) \/ 4\),\s*92px\)/,
    );
  });

  it('abaixo de 780 px: teclas de 44, com o puxador de 56 px (#229, #249)', () => {
    // Depois do bloco de 840 px (mesma especificidade): senão a regra de 48 vence.
    const last = simple.lastIndexOf('@media (max-height: 779px)');
    expect(last).toBeGreaterThan(simple.indexOf('@media (max-height: 839px)'));
    const block = simple.slice(last);
    expect(block).toContain('--key-h-mixing: 44px');
    expect(block).not.toContain('--transport');
  });

  it('com o loop abaixo de 800 px o visor fecha, as teclas descem a 44 e as faixas a 68 (#282)', () => {
    const last = simple.lastIndexOf('@media (max-height: 799px)');
    expect(last).toBeGreaterThan(simple.indexOf('@media (max-height: 839px)'));
    const block = mediaBlock(simple.slice(last), 799);
    expect(block).toMatch(/\[data-view='mixagem'\]\[data-loop\]\s*\{[^}]*--key-h-mixing:\s*44px/);
    expect(block).toMatch(/\[data-loop\] \.visor\s*\{[^}]*gap:\s*4px/);
    expect(block).toMatch(/\[data-loop\] \.stems > div\s*\{[^}]*--lane-h:\s*clamp\(68px,/);
  });

  it('a lista dos stems rola por dentro só quando as faixas não cabem; a última corta o que passa dela', () => {
    expect(simple).toMatch(/\[data-view='mixagem'\] \.stems\s*\{[^}]*overflow-y:\s*auto/);
    expect(simple).toMatch(/\.stems > div > section:last-child\s*\{[^}]*overflow:\s*clip/);
  });
});

describe('Puxador do Treino (#229, #249): faixa de 56 px de ponta a ponta, logo acima do transporte', () => {
  const handle = read('../training/TrainingHandle.module.css');

  it('tem 56 px (bem acima do alvo de toque), a alça de 44×5 e arrasta (touch-action: none)', () => {
    expect(handle).toMatch(/\.handle\s*\{[^}]*height:\s*56px/);
    expect(handle).toMatch(/\.handle\s*\{[^}]*touch-action:\s*none/);
    expect(handle).toMatch(/\.bar\s*\{[^}]*width:\s*44px;[^}]*height:\s*5px/);
  });

  it('as duas telas o encostam nas bordas (sem margem) e o puxador não tem cor solta', () => {
    expect(read('SimpleMixer.module.css')).toMatch(/\.pull\s*\{[^}]*margin:\s*0;/);
    expect(read('PresetsScreen.module.css')).toMatch(/\.pull\s*\{[^}]*margin:\s*0;/);
  });

  it('o transporte encosta nele (sem folga em cima) e o puxador não tem cor solta', () => {
    expect(read('SimpleMixer.module.css')).toMatch(/\.transport\s*\{[^}]*padding:\s*0 var/);
    expect(handle).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

describe('Transporte igual em Mixagem, Trechos e Presets, com e sem clique (#244)', () => {
  const transport = read('Transport.module.css');
  const parts = read('SectionParts.module.css');

  it('Transport simple e FineTransport phone têm a mesma caixa (84×80) e o mesmo ícone (48)', () => {
    expect(transport).toMatch(/\.simple \.skip\s*\{[^}]*width:\s*84px;[^}]*height:\s*80px/);
    expect(transport).toMatch(/\.simple \.play\s*\{[^}]*height:\s*80px/);
    expect(transport).toMatch(/\.simple \.play span\s*\{[^}]*font-size:\s*48px/);
    expect(parts).toMatch(/\.fine\s*\{[^}]*width:\s*84px;\s*height:\s*80px/);
    expect(parts).toMatch(/\.play\s*\{[^}]*height:\s*80px/);
    expect(parts).toMatch(/\.play \.playIcon\s*\{[^}]*font-size:\s*48px/);
  });

  it('nenhuma tela encolhe o transporte por altura ou pelo clique, e a variante compact saiu', () => {
    for (const name of [
      'SimpleMixer.module.css',
      'PresetsScreen.module.css',
      'SectionParts.module.css',
      'Transport.module.css',
    ])
      expect(read(name), name).not.toMatch(/--transport-(h|skip)/);
    expect(transport).not.toContain('.compact');
  });

  it('o pé das três telas é o mesmo (14 px + área segura), para o puxador ficar no mesmo pixel', () => {
    const foot = /padding:\s*0 var\(--space-4\) calc\(14px \+ env\(safe-area-inset-bottom\)\)/;
    expect(read('SimpleMixer.module.css')).toMatch(foot);
    expect(read('PresetsScreen.module.css')).toMatch(foot);
  });
});

describe('Trechos é o mesmo mixer da Mixagem, só com outra parte trocada (#247)', () => {
  const simple = read('SimpleMixer.module.css');

  it('não há mais uma tela à parte: Trechos é um estado do SimpleMixer', () => {
    expect(existsSync(join(__dirname, 'SectionsScreen.tsx'))).toBe(false);
    expect(existsSync(join(__dirname, 'SectionsScreen.module.css'))).toBe(false);
    const tsx = readFileSync(join(__dirname, 'SimpleMixer.tsx'), 'utf8');
    expect(tsx).toContain("data-view={mixing ? 'mixagem' : trechos ? 'trechos' : 'mixer'}");
    expect(tsx).toContain('data-compact={compact || undefined}');
  });

  it('abaixo de 840 px o guia em repouso sai da vista (só para leitor de tela) e o do rascunho fica (#249)', () => {
    const parts = read('SectionParts.module.css');
    const block = mediaBlock(parts, 839);
    expect(block).toMatch(/\.guide\[data-guide='rest'\]/);
    expect(block).toMatch(/position: absolute/);
    expect(block).not.toMatch(/data-guide='(draft|new)'/);
    expect(block).not.toMatch(/display: none/);
  });

  it('o visor, as teclas, o título e o "Todos · N" mudam por `data-compact`, nas duas telas', () => {
    for (const part of [
      '.names',
      '.clockRow',
      '.now',
      '.total',
      '.keys',
      '.aside',
      '.jumps',
      '.presets > .sectionHead',
      '.links > :last-child',
    ])
      expect(simple, part).toContain(`[data-compact] ${part} {`);
    // O que é só da Mixagem (Salvar, linha do loop/clique e os stems) não vaza para os Trechos.
    expect(simple).toContain("[data-view='mixagem'] .save {");
    expect(simple).toContain("[data-view='mixagem'] .stems {");
    expect(simple).not.toContain("[data-view='trechos'] .stems");
    expect(simple).not.toContain("[data-view='trechos'] .save");
  });

  it('os Trechos entram no lugar dos stems com a mesma cadência: 20% da troca, depois a cada 8%', () => {
    /** O `transition-delay` (em frações de `--dur-mixing`) da regra de um seletor. */
    const delay = (selector: string): number => {
      const start = simple.indexOf(`${selector} {`);
      expect(start, selector).toBeGreaterThanOrEqual(0);
      const rule = simple.slice(start, simple.indexOf('}', start));
      const match = /transition-delay:\s*calc\(var\(--dur-mixing\) \* ([\d.]+)\)/.exec(rule);
      return Number(match?.[1]);
    };
    const stems = [1, 2, 3, 4].map((n) =>
      delay(`[data-view='mixagem'] .stems section:nth-child(${String(n)})`),
    );
    expect(stems).toEqual([0.2, 0.28, 0.36, 0.44]);
    // O trecho (o 1º, aos 20%), o cabeçalho da lista e as linhas já existentes, uma a uma (+8%);
    // as demais, junto da 4ª; as pontas entram com a 2ª linha.
    expect(delay("[data-view='trechos'] .summary")).toBe(0.2);
    expect(delay("[data-view='trechos'] .listHead")).toBe(0.28);
    expect(
      delay("[data-view='trechos'] .rows > li:nth-child(2),\n[data-view='trechos'] .edgeButtons"),
    ).toBe(0.44);
    expect(delay("[data-view='trechos'] .rows > li:nth-child(3)")).toBe(0.52);
    expect(delay("[data-view='trechos'] .rows > li:nth-child(n + 4)")).toBe(0.6);
  });

  it('a troca usa o mesmo tempo e a mesma curva da Mixagem (tokens, nada solto)', () => {
    expect(simple).toMatch(/--swap:\s*var\(--dur-mixing\) var\(--ease-out\)/);
    // Sai em 30% da troca e entra em 60%, como as faixas dos stems.
    expect(simple).toMatch(
      /\.rise,\s*\.rows > li,\s*p\.rows\s*\{[^}]*transform:\s*translateY\(calc\(48px \* var\(--motion\)\)\);[^}]*calc\(var\(--dur-mixing\) \* 0\.3\) var\(--ease-out\)/,
    );
    expect(simple).toMatch(
      /\[data-view='trechos'\] \.rise,[^{]*\{[^}]*transition-duration:\s*calc\(var\(--dur-mixing\) \* 0\.6\)/,
    );
  });
});
