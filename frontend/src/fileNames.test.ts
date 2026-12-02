/// <reference types="node" />
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/* No Windows (sem diferença de maiúscula), `./Pagination` também acha `pagination.ts`, e o
   `tsc` quebra o build. Dois arquivos da mesma pasta não podem ter nomes (sem a extensão
   final) que só diferem na maiúscula. */

function clashes(dir: string): string[] {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      out.push(...clashes(path));
      continue;
    }
    const key = name.replace(/\.[^.]+$/, '').toLowerCase();
    const other = seen.get(key);
    if (other && other.replace(/\.[^.]+$/, '') !== name.replace(/\.[^.]+$/, ''))
      out.push(`${relative(__dirname, path)} × ${other}`);
    else seen.set(key, name);
  }
  return out;
}

it('nenhum arquivo difere de outro só na maiúscula (quebra o build no Windows)', () => {
  expect(clashes(__dirname)).toEqual([]);
});
