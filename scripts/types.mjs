// Declaration imports also need file extensions under NodeNext resolution.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = 'dist/types';
for (const name of await readdir(root, { recursive: true })) {
  if (!name.endsWith('.d.ts')) continue;
  const file = join(root, name);
  const source = await readFile(file, 'utf8');
  const output = source.replace(/(from\s+|import\()(['"])(\.{1,2}\/[^'"]+)\2/g,
    (match, before, quote, path) => /\.[a-z]+$/i.test(path) ? match : before + quote + path + '.js' + quote);
  if (source !== output) await writeFile(file, output);
}
