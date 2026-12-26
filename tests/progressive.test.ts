import { afterEach, expect, it, vi } from 'vitest';
import { marked } from 'marked';
import { createLoader, inspectSource, renderProgressiveMarkdown } from '../src/loader';
import { mount } from '../src/index';
import harness from './worker-harness.cjs';
import { createMessageCompiler } from '../src/compiler';
import { DilSandbox } from '../vendor/dil/sandbox.js';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});

afterEach(() => { document.body.replaceChildren(); });

it.each(['预算 $100 和 $200', '$19.99', '1 < 2，a <= b', '$.customer_name', 'USD \\$12',
  '~~~js\n<card>{x}</card>\n~~~', '用 `$x^2$` 展示源码'])('streams literal prose without the runtime: %s', text => {
  for (let i = 0; i <= text.length; i++) expect(inspectSource(text.slice(0, i)).kind).toBe('markdown');
});

it('identifies formulas without treating TeX braces or comparisons as DIL', () => {
  for (const text of ['$x^2$', '$x<y$', '$100$', '$$x', '\\(x\\)', '\\[x\\]', '$\\frac{1}{2}$']) {
    expect(inspectSource(text).kind).toBe('math');
    expect(inspectSource(text + '\n<card>').kind).toBe('dil');
  }
  expect(inspectSource('~~~svg\n<svg/>\n~~~', true).kind).toBe('dil');
});

it('shares concurrent requests and permits retry after failure', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('ok');
  const loader = createLoader(fetcher);
  const pending = loader.preload();
  expect(loader.load()).toBe(pending);
  await expect(pending).rejects.toThrow('offline');
  await expect(loader.load()).resolves.toBe('ok');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('reuses connected paragraphs while parsing only the suffix, including a changed reference', () => {
  const node = document.body.appendChild(document.createElement('div'));
  const render = vi.fn((el: HTMLElement, text: string) => { el.innerHTML = marked.parse(text) as string; });
  const prefix = '# Title\n\nA **paragraph**\n\n';
  renderProgressiveMarkdown(node, prefix + 'Next', render);
  const first = node.firstChild;
  const mutations = new MutationObserver(() => {});
  mutations.observe(node, { childList: true });
  for (const tail of ['Next line', 'Next [link][a]\n\n[a]: /a', '1. first\n\n2. second', '~~~\n\ncode\n~~~', '| A |\n|---|\n| b |']) {
    renderProgressiveMarkdown(node, prefix + tail, render);
    expect(node.firstChild).toBe(first);
    expect(render.mock.calls.at(-1)![1]).toBe(tail);
    const expected = document.createElement('div');
    expected.innerHTML = marked.parse(prefix + tail) as string;
    expect(node.innerHTML).toBe(expected.innerHTML);
  }
  expect(mutations.takeRecords().some(m => [...m.removedNodes].includes(first!))).toBe(false);
  mutations.disconnect();
  renderProgressiveMarkdown(node, 'Changed', render);
  expect(node.textContent?.trim()).toBe('Changed');
});

it('keeps formulas and streamed static cards off the Worker, then enables actual controls', async () => {
  const node = document.body.appendChild(document.createElement('div'));
  const view = mount(node, { markdownRenderer: (el, text) => { el.innerHTML = marked.parse(text) as string; } });
  const root = node.firstElementChild!.shadowRoot!;
  const before = harness.instances.length;
  const update = (text: string) => view.update({ messageId: 'm', text, streaming: true });
  update('Formula $x^2$');
  expect(root.querySelector('.katex')).not.toBeNull();
  update('Formula $x^2$\n\nAfter');
  update('Formula $y^2$\n\nAfter');
  expect(root.querySelector('annotation')!.textContent).toBe('y^2');
  const source = '<card key="a"><text>库存 **12**</text></card>';
  for (let i = 1; i <= source.length; i++) update(source.slice(0, i));
  expect(root.querySelector('[data-d-component=card]')!.textContent).toContain('库存 12');
  expect(harness.instances.length).toBe(before);
  update(source + '\n{@body const [n,setN]=DIL.useState(2)}<button onClick={()=>setN(n+1)}>{n}</button>');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(harness.instances.length).toBe(before + 1);
  root.querySelector('button')!.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(root.querySelector('button')!.textContent).toBe('3');
  view.destroy();
});

it('reconstructs Worker updates, preserves event results and requests a full snapshot on a lost version', async () => {
  const compiler = createMessageCompiler();
  const program = (text: string) => {
    const c = compiler.compile(text, { preserveMarkdown: true, streaming: true });
    return { compiledDil: c.code, constants: c.constants, appData: c.appData };
  };
  const base = '{@body const [n,setN]=DIL.useState(1)}' + '<card><text>{n}</text></card>'.repeat(8);
  const worker = harness.createWorkerHarness(), original = harness.createWorkerHarness();
  const snapshot = vi.fn(), sandbox = new DilSandbox({ onSnapshot: snapshot });
  const send = vi.spyOn(sandbox, 'send').mockReturnValue(true);
  const first = program(base);
  worker.createRunner('id', { ...first, patches: true });
  original.createRunner('id', first);
  sandbox.handle(worker.latest);
  for (const tail of ['\n追加', '\n追加内容', '\n<button onClick={()=>setN(2)}>更改</button>']) {
    const data = program(base + tail);
    worker.setCompiledDil(data); original.setCompiledDil(data);
    expect(worker.latest.tree).toBeUndefined();
    expect(worker.latest.patch.keep).toBe(8);
    expect(JSON.stringify(worker.latest).length).toBeLessThan(JSON.stringify(original.latest).length);
    sandbox.handle(worker.latest);
    expect(snapshot.mock.calls.at(-1)![0].tree).toEqual(original.latest.tree);
  }
  const button = harness.nodes(original.latest.tree, 'button')[0];
  worker.trigger(button.p.onClick.__dilFn, []); await worker.flush();
  sandbox.handle(worker.latest);
  expect(harness.text(worker.latest.tree)).toContain('22222222');
  const baseline = worker.latest;
  worker.setCompiledDil(program(base + '\nmore'));
  const count = snapshot.mock.calls.length;
  sandbox.handle({ ...worker.latest, patch: { ...worker.latest.patch, base: -1 } });
  expect(send).toHaveBeenCalledWith({ kind: 'resync' });
  expect(snapshot).toHaveBeenCalledTimes(count);
  sandbox.handle({ ...baseline, reason: 'resync' });
  sandbox.handle(worker.latest);
  expect(snapshot.mock.calls.at(-1)![0].tree.c.at(-1).p.source).toContain('more');
  sandbox.dispose();
});
