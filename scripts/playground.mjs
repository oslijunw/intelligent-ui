import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const base = new URL('../', import.meta.url);
const examples = JSON.parse(await readFile(new URL('examples/index.json', base), 'utf8'));
const files = new Set([
  '/playground/index.html', '/playground/main.js', '/playground/style.css',
  '/dist/intelligent-ui.esm.js', '/dist/intelligent-ui-loader.esm.js',
  '/dist/intelligent-ui.js', '/dist/intelligent-ui-loader.js', '/dist/manifest.json',
  '/examples/index.json', ...examples.map(({ id }) => '/examples/' + id + '.dil'),
]);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.dil': 'text/plain' };
const port = Number(process.env.PORT || 4173);
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
  const path = req.url.split('?')[0];
  const file = ['/', '/playground/', '/playground'].includes(path) ? '/playground/index.html' : path;
  if (!files.has(file)) return res.writeHead(404).end();
  try {
    const bytes = await readFile(new URL(file.slice(1), base));
    res.writeHead(200, { 'Content-Type': mime[extname(file)] + '; charset=utf-8', 'Content-Length': bytes.length });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch { res.writeHead(404).end(); }
});
server.listen(port, '127.0.0.1', () => console.log('Nous Intelligent UI  http://127.0.0.1:' + server.address().port + '/'));
