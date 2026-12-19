/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/* Guarda da linguagem Impresso: todo `var(--x)` existe, os pares de cor passam no AA nos dois
   temas e os dois blocos do tema escuro (sistema e seletor) são iguais. */

const SRC = join(__dirname, '..');
const tokensCss = readFileSync(join(__dirname, 'tokens.css'), 'utf8');

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (/\.(css|tsx?)$/.test(name) && !name.endsWith('.test.ts')) out.push(path);
  }
  return out;
}

/** Declarações `--nome: valor;` de um trecho de CSS. */
function declarations(css: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const [, name = '', value = ''] of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g))
    map.set(name, value.trim());
  return map;
}

function block(selector: string): string {
  const start = tokensCss.indexOf(selector);
  if (start < 0) throw new Error(`bloco ${selector} não encontrado`);
  const open = tokensCss.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < tokensCss.length; i++) {
    if (tokensCss[i] === '{') depth++;
    if (tokensCss[i] === '}' && --depth === 0) return tokensCss.slice(open + 1, i);
  }
  throw new Error(`bloco ${selector} sem fim`);
}

const light = declarations(block(':root {'));
const darkSystem = declarations(block(":root:not([data-theme='light'])"));
const darkPicked = declarations(block(":root[data-theme='dark']"));
const dark = new Map([...light, ...darkPicked]);

describe('tokens', () => {
  it('todo var(--x) usado no app está declarado (sem token antigo esquecido)', () => {
    const all = files(SRC);
    const declared = new Set<string>(light.keys());
    // Variáveis locais: declaradas em algum CSS ou setadas por style={{ '--x': … }} no TSX.
    for (const path of all) {
      const text = readFileSync(path, 'utf8');
      for (const [, name = ''] of text.matchAll(/(--[a-z0-9-]+)\s*:/g)) declared.add(name);
      for (const [, name = ''] of text.matchAll(/['"](--[a-z0-9-]+)['"]/g)) declared.add(name);
    }
    const missing: string[] = [];
    for (const path of all) {
      const text = readFileSync(path, 'utf8');
      for (const [, name = ''] of text.matchAll(/var\((--[a-z0-9-]+)\)?/g)) {
        // Prefixos montados em runtime (`var(--stem-${stem})`) são conferidos pelo nome completo.
        if (name.endsWith('-')) continue;
        if (!declared.has(name)) missing.push(`${relative(SRC, path)}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('o hardware do LED (--led-*) é de :root e igual nos dois temas, nunca redefinido no escuro', () => {
    const hardware = [
      '--led-back',
      '--led-off',
      '--led-lit',
      '--led-white',
      '--led-vocals',
      '--led-drums',
      '--led-bass',
      '--led-other',
      '--led-dim',
      '--led-red',
      '--led-dead',
      '--led-stuck-a',
      '--led-stuck-b',
      '--led-crack',
      '--led-seq-step',
      '--led-heat-1',
      '--led-heat-2',
    ];
    for (const name of hardware) {
      expect(light.get(name), name).toMatch(/^#[0-9a-f]{6}$/);
      expect(darkSystem.has(name), name).toBe(false);
      expect(darkPicked.has(name), name).toBe(false);
    }
  });

  it('os dois blocos do tema escuro são iguais', () => {
    expect(Object.fromEntries(darkSystem)).toEqual(Object.fromEntries(darkPicked));
  });
});

function resolve(theme: Map<string, string>, name: string): string {
  let value = theme.get(name);
  for (let i = 0; value?.startsWith('var(') && i < 5; i++) {
    value = theme.get(value.slice(4, -1));
  }
  if (!value?.startsWith('#')) throw new Error(`${name} não é uma cor hex: ${String(value)}`);
  return value;
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ['--ink', '--muted', '--good', '--bad-text', '--warn'];
const NON_TEXT = [
  '--stem-vocals',
  '--stem-drums',
  '--stem-bass',
  '--stem-other',
  '--offset',
  '--bad',
];

describe.each([
  ['claro', light],
  ['escuro', dark],
])('contraste AA no tema %s', (_name, theme) => {
  const pairs: [string, string, number][] = [
    ...TEXT.flatMap((t): [string, string, number][] => [
      [t, '--bg', 4.5],
      [t, '--paper', 4.5],
    ]),
    ...NON_TEXT.flatMap((t): [string, string, number][] => [
      [t, '--bg', 3],
      [t, '--paper', 3],
    ]),
    ['--on-ink', '--ink', 4.5],
    ['--solo-ink', '--solo', 4.5],
    ['--on-offset', '--offset', 4.5],
    ['--ink', '--bad-soft', 4.5],
    ['--ink', '--good-soft', 4.5],
    ['--qr-dark', '--qr-light', 7],
  ];
  it.each(pairs)('%s sobre %s ≥ %s:1', (fg, bg, min) => {
    expect(contrast(resolve(theme, fg), resolve(theme, bg))).toBeGreaterThanOrEqual(min);
  });
});
