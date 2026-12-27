import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, readdir, unlink, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const assets = path.join(root, 'dist');
const cache = path.join(root, '.cache');
const mathStylesPlugin = {
  name: 'self-contained-math-fonts', setup(api) {
    api.onLoad({ filter: /katex[\\/]dist[\\/]katex\.min\.css$/ }, async args => {
      let css = await readFile(args.path, 'utf8');
      const fonts = new Map();
      for (const match of css.matchAll(/src:([^;}]+)/g)) {
        const file = /url\(([^)]+\.woff2)\)/.exec(match[1])?.[1];
        if (file && !fonts.has(file)) fonts.set(file, (await readFile(path.resolve(path.dirname(args.path), file))).toString('base64'));
      }
      css = css.replace(/src:([^;}]+)/g, (source, urls) => {
        const file = /url\(([^)]+\.woff2)\)/.exec(urls)?.[1];
        return file && fonts.has(file) ? `src:url(data:font/woff2;base64,${fonts.get(file)}) format("woff2");font-display:swap` : source;
      });
      return { contents: css, loader: 'text' };
    });
  },
};
await mkdir(cache, { recursive: true }); await mkdir(assets, { recursive: true });
// Regenerate declarations from the current sources, including after file removals.
await rm(path.join(assets, 'types'), { recursive: true, force: true });
const { buildFrameHtml } = require('../vendor/dil/frame.cjs');
await writeFile(path.join(cache, 'runner.html'), buildFrameHtml());

const catalog = await build({
  absWorkingDir: root, entryPoints: ['src/catalog.ts'], bundle: true,
  format: 'esm', platform: 'node', write: false, loader: { '.css': 'text' }, plugins: [mathStylesPlugin],
});
const catalogPath = path.join(cache, 'catalog.mjs');
await writeFile(catalogPath, catalog.outputFiles[0].contents);
const { componentNames } = await import(pathToFileURL(catalogPath).href);
const notices = await Promise.all([
  readFile(path.join(root, 'vendor/dil/LICENSE'), 'utf8'),
  readFile(path.join(root, 'node_modules/acorn/LICENSE'), 'utf8'),
  readFile(path.join(root, 'node_modules/marked/LICENSE.md'), 'utf8'),
  readFile(path.join(root, 'node_modules/katex/LICENSE'), 'utf8'),
  readFile(path.join(root, 'licenses/KaTeX-fonts.txt'), 'utf8'),
]);
const licenses = notices.join('\n\n');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = {
  protocolVersion: 'dil-1', catalogVersion: '5', components: componentNames,
  source: 'Disdjj/intelligent-ui-demo@33297b8629c82fa5b7cc15dcd157ce90821463f3',
  files: {},
};
const rawPlugin = {
  name: 'embedded-runner', setup(api) {
    api.onResolve({ filter: /\.html\?raw$/ }, args => ({ path: path.resolve(args.resolveDir, args.path.slice(0, -4)), namespace: 'raw' }));
    api.onLoad({ filter: /.*/, namespace: 'raw' }, async args => ({ contents: await readFile(args.path, 'utf8'), loader: 'text' }));
  },
};
for (const [format, alias] of [['iife', 'intelligent-ui.js'], ['esm', 'intelligent-ui.esm.js'], ['iife', 'intelligent-ui-loader.js'], ['esm', 'intelligent-ui-loader.esm.js']]) {
  const lightweight = alias.startsWith('intelligent-ui-loader.');
  const output = await build({
    absWorkingDir: root, entryPoints: [lightweight ? 'src/loader.ts' : 'src/index.ts'], bundle: true, write: false,
    format, globalName: format === 'iife' ? (lightweight ? 'IntelligentUILoader' : 'IntelligentUI') : undefined,
    minify: true, legalComments: 'inline', target: ['es2022'], platform: 'browser',
    loader: { '.css': 'text' }, plugins: [rawPlugin, mathStylesPlugin],
    banner: { js: `/*! Nous Intelligent UI | Includes DIL by DJJ (MIT). Third-party notices:\n${(lightweight ? notices[0] : licenses).replace(/\*\//g, '* /')}\n*/` },
  });
  const bytes = output.outputFiles[0].contents;
  const sha256 = digest(bytes), file = alias.replace(/\.js$/, `.${sha256.slice(0, 16)}.js`);
  await writeFile(path.join(assets, file), bytes);
  await writeFile(path.join(assets, alias), bytes);
  manifest.files[alias] = { file, sha256, size: bytes.length, mediaType: 'text/javascript' };
}
const licenseHash = digest(licenses), licenseFile = `licenses.${licenseHash.slice(0, 16)}.txt`;
await writeFile(path.join(assets, licenseFile), licenses);
await writeFile(path.join(assets, 'LICENSES.txt'), licenses);
manifest.files['LICENSES.txt'] = { file: licenseFile, sha256: licenseHash, mediaType: 'text/plain' };
await writeFile(path.join(assets, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
// Only superseded build output is removed. No user files or runtime data live here.
const keep = new Set(Object.values(manifest.files).map(row => row.file));
for (const name of await readdir(assets)) {
  if (/^(?:intelligent-ui(?:-loader)?(?:\.esm)?\.[a-f0-9]{16}\.js|licenses\.[a-f0-9]{16}\.txt)$/.test(name) && !keep.has(name)) await unlink(path.join(assets, name));
}
console.error(`Built ${manifest.protocolVersion}; ${componentNames.length} components; prebuilt browser sandbox.`);
