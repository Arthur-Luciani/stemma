/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/* Guarda do movimento (#68, ADR 0024): curva e duração de `transition` e `animation` só pelos
   tokens de `tokens.css`. Nada de `200ms`, `ease-out` ou `cubic-bezier(…)` solto num CSS, nem
   `transition`/`animation` em `style={{}}`. */

const SRC = join(__dirname, '..');

function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, ext, out);
    else if (ext.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

const MOTION_PROPERTY =
  /(?:^|[;{\s])((?:transition|animation)(?:-(?:duration|delay|timing-function))?)\s*:\s*([^;{}]+)[;}]/g;

/** Tira `var(...)` e `calc(...)` (com o que vier dentro): o que sobra não pode ser literal. */
function withoutTokens(value: string): string {
  let out = value;
  let previous = '';
  while (out !== previous) {
    previous = out;
    out = out.replace(/(?:var|calc)\([^()]*\)/g, ' ');
  }
  return out;
}

const LITERAL =
  /\b\d*\.?\d+m?s\b|\bcubic-bezier\(|\bsteps\(|\bease(?:-in|-out|-in-out)?\b|\blinear\b/;

/** Declarações de movimento com duração ou curva literal, como `arquivo: propriedade: valor`. */
function literalMotion(path: string): string[] {
  const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const found: string[] = [];
  for (const [, property = '', value = ''] of css.matchAll(MOTION_PROPERTY)) {
    if (LITERAL.test(withoutTokens(value)))
      found.push(`${relative(SRC, path)}: ${property}: ${value.trim()}`);
  }
  return found;
}

describe('movimento só pelos tokens', () => {
  it('nenhum CSS tem duração ou curva fora dos tokens', () => {
    const offenders = files(SRC, /\.css$/)
      .filter((path) => !path.endsWith('tokens.css'))
      .flatMap(literalMotion);
    expect(offenders).toEqual([]);
  });

  it('o guarda acusa literais e aceita tokens', () => {
    expect(LITERAL.test(withoutTokens('opacity 200ms ease-out'))).toBe(true);
    expect(LITERAL.test(withoutTokens('x var(--dur-fade) cubic-bezier(0.2, 0.8, 0.2, 1)'))).toBe(
      true,
    );
    expect(
      LITERAL.test(
        withoutTokens(
          'rise var(--dur-sheet-in) var(--ease-out) both, fill calc(var(--i) * var(--cascade-step))',
        ),
      ),
    ).toBe(false);
  });

  it('nenhum componente anima por style inline', () => {
    const offenders = files(SRC, /\.tsx?$/).filter((path) => {
      const code = readFileSync(path, 'utf8');
      return (
        /style=\{\{[^}]*\b(?:transition|animation)\w*\s*:/.test(code) ||
        /\.style\.(?:transition|animation)/.test(code)
      );
    });
    expect(offenders.map((path) => relative(SRC, path))).toEqual([]);
  });
});
