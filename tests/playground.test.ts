import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import harness from './worker-harness.cjs';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
vi.mock('../dist/intelligent-ui.esm.js', () => import('../src/index'));

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it('connects the local examples, editor, stream controls and state inspector', async () => {
  document.body.innerHTML = readFileSync('playground/index.html','utf8').split('<body>')[1].split('</body>')[0];
  const byId = (id: string) => document.getElementById(id)!;
  const frames = new Map<number, FrameRequestCallback>();
  let seq = 0;
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => { frames.set(++seq, f); return seq; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const frame = () => {
    for (const [id, task] of [...frames]) { frames.delete(id); task(performance.now() + 120); }
  };
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(url.slice(3), 'utf8')));
  await import('../playground/main.js');
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));
  await flush();
  const code = byId('code') as HTMLTextAreaElement;
  const select = byId('demo') as HTMLSelectElement;
  const preview = () => byId('answer').firstElementChild!.shadowRoot!.querySelector('.dil-root')!;
  expect(select.options).toHaveLength(22);
  expect([...select.options].map(option => option.value)).toEqual(expect.arrayContaining(['electric-field','mass-spectrometer']));
  expect(preview().querySelector('svg')).toBeTruthy();
  code.select(); code.dispatchEvent(new Event('beforeinput'));
  code.value = '{@body const [n,setN]=DIL.useState(3)}<button onClick={()=>setN(n+1)}>{n}</button>';
  code.dispatchEvent(new Event('input')); frame(); await flush();
  preview().querySelector('button')!.click(); await flush();
  byId('stateTab').click();
  expect(JSON.parse(byId('state').textContent!)).toEqual({ n: 4 });
  byId('codeTab').click();
  byId('reset').click(); await flush();
  expect(code.value).toContain('退台');
  byId('play').click(); frame();
  expect(code.readOnly).toBe(true);
  byId('play').click();
  expect(byId('play').textContent).toContain('继续');
  byId('play').click(); byId('finish').click(); await flush();
  expect(preview().getAttribute('aria-busy')).toBe('false');
  expect(code.readOnly).toBe(false);
  select.value = 'waves'; select.dispatchEvent(new Event('change')); await flush();
  expect(preview().textContent).toContain('水波');
  expect(byId('status').textContent).toBe('');
  select.value = 'phantom-traffic'; select.dispatchEvent(new Event('change')); await flush();
  expect(preview().querySelector('[data-d-component="timeline"]')).toBeTruthy();
  expect(preview().textContent).toContain('幽灵堵车');
  select.value = 'waves'; select.dispatchEvent(new Event('change')); await flush();
  select.value = 'velocity-selector'; select.dispatchEvent(new Event('change')); await flush();
  expect(preview().querySelector('.katex')).toBeTruthy();
  [...preview().querySelectorAll('button')].find(b => b.textContent === '反转电场')!.click();
  await flush();
  expect(JSON.parse(byId('state').textContent!).electric).toBe(1.5);
  select.value = 'waves'; select.dispatchEvent(new Event('change')); await flush();
  harness.instances.forEach(instance => instance.dispose());
});
