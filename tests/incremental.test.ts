import { afterEach, describe, expect, it, vi } from 'vitest';
import compiler from '../vendor/dil/compiler/index.js';
import { compileSource, createMessageCompiler } from '../src/compiler';
import harness from './worker-harness.cjs';
import { renderMarkdown } from '../src/markdown';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';

const payload = (c: ReturnType<typeof compileSource>) => ({ compiledDil: c.code, constants: c.constants, appData: c.appData });
const plainResult = (c: any) => ({ code: c.code, constants: c.constants, appData: c.appData, diagnostics: c.diagnostics,
  fallbackMarkdown: c.fallbackMarkdown, proseMarkdown: c.proseMarkdown, stateKeys: c.stateKeys });
const flush = async () => { await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
const views: ReturnType<typeof mount>[] = [];
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); vi.restoreAllMocks(); });

const first = '{@body const [n,setN]=DIL.useState(1)}\n<card key="a"><input value={n} onChange={setN}/><text>{n}</text></card>';
const markdown = '\n\n**Markdown**\n\n';
const second = '<card key="b"><button onClick={()=>setN(n+1)}>next</button><text>{n}</text></card>';

describe('message-local incremental compilation and conservative execution reuse', () => {
  it('does not cache a failed dependency or move the following hooks to a different slot', async () => {
    const cached = createMessageCompiler(), worker = harness.createWorkerHarness();
    const input = `{@body const [mode,setMode] = DIL.useState(0)}
{@body const sample = DIL.useMemo(()=> 7, [mode === 1 ? missing.dependency : mode])}
{@body const ref = DIL.useRef(10)}
<button onClick={()=>{ref.current++;setMode(mode+1)}}>继续</button>
<title>{sample}</title><caption>{ref.current}</caption>`;
    worker.createRunner('dependencies', payload(cached.compile(input)));
    for (const [result, count] of [['—', '11'], ['7','12']]) {
      worker.trigger(harness.nodes(worker.latest.tree, 'button')[0].p.onClick.__dilFn, []);
      await worker.flush();
      expect(harness.text(harness.nodes(worker.latest.tree, 'title')[0])).toBe(result);
      expect(harness.text(harness.nodes(worker.latest.tree, 'caption')[0])).toBe(count);
    }
    worker.setCompiledDil(payload(cached.compile(input.replace('()=> 7', '()=> 8'))));
    expect(harness.text(harness.nodes(worker.latest.tree, 'title')[0])).toBe('8');
    expect(worker.messages.filter((m: any) => m.kind === 'failure')).toEqual([]);
  });

  it('defers partial script blocks and isolates a failed memo after a function in a single body', async () => {
    const source = `<title>火星基地</title>
{@body
const [cap,setCap] = DIL.useState(300);
function runSim() { const cum = cap * 48; return {cum, logs: []}; }
const sim = DIL.useMemo(() => {
  const main = runSim();
  return {cum, logs};
}, [cap]);
function preset() { setCap(800); }
const logCount = sim.logs.length;
}
<button onClick={preset}>扩建</button><text>{cap}</text><text>{sim.cum}</text><text>{logCount}</text>`;
    const cached = createMessageCompiler(), worker = harness.createWorkerHarness();
    const partial = cached.compile(source.slice(0, source.indexOf('return {cum, logs};')), { streaming: true, preserveMarkdown: true });
    expect(partial.fallbackMarkdown).not.toContain('runSim');
    expect(Object.values(partial.constants).join('')).not.toContain('runSim');
    worker.createRunner('block', { ...payload(cached.compile(source)), diagnostics: {enabled:true,sourceVersion:1,streaming:false} });
    expect(harness.text(worker.latest.tree)).toBe('火星基地扩建300——');
    const errors = worker.messages.filter((m: any) => m.phase === 'fallback').map((m: any) => m.detail);
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({boundary:'memo', location:{line:5,column:1}}),
      expect.objectContaining({boundary:'statement', location:{line:10,column:1}}),
    ]));
    worker.trigger(harness.nodes(worker.latest.tree, 'button')[0].p.onClick.__dilFn, []);
    await worker.flush();
    worker.setCompiledDil(payload(cached.compile(source.replace('return {cum, logs};', 'return main;'))));
    expect(harness.text(worker.latest.tree)).toBe('火星基地扩建800384000');
    expect(worker.messages.filter((m: any) => m.kind === 'failure')).toHaveLength(0);
  });

  it('never exposes an unfinished multiline memo factory as prose', () => {
    const cached = createMessageCompiler();
    const prefix = '<column><title>前置</title>\n{@body const calc = DIL.useMemo(() => {\n  const privateInput = 17\n';
    const interim = cached.compile(prefix, {streaming:true, preserveMarkdown:true});
    expect(interim.fallbackMarkdown).not.toContain('privateInput');
    expect(Object.values(interim.constants).join('')).not.toContain('privateInput');
    const worker = harness.createWorkerHarness();
    worker.createRunner('factory', payload(cached.compile(prefix + 'return privateInput\n}, [])}<text>{calc}</text></column>')));
    expect(harness.text(worker.latest.tree)).toBe('前置17');
  });

  it.each([
    first + markdown + second,
    '<column><card>{@body const [n,setN]=DIL.useState(7)}<slider value={n} onChange={setN}/><title text={n}/></card></column>',
    '<row>{#each [1,2] as item}{@body const price = item * 2}<text text={price}/>{/each}</row>',
    '<card><text>A</text></card>\n```dil\n<card>{bad}</card>\n```\n\\{literal}\n<text>B</text>',
    '<svg><g><text x="2">图</text></g></svg>\n<card>{#if true}<text>ok</text>{/if}</card>',
    '<card><text>A</card>\n<text>{missing.deep}</text>\n{@body const missing={deep:2}}',
  ])('matches full compilation through every prefix, including repair and finalization', source => {
    const cached = compiler.createCompiler();
    for (let length = 0; length <= source.length; length++) {
      const text = source.slice(0, length), options = { preserveMarkdown: true, streaming: true };
      expect(plainResult(cached.compile(text, options)), String(length)).toEqual(plainResult(compiler.compile(text, options)));
    }
    expect(plainResult(cached.compile(source, { preserveMarkdown: true, streaming: false })))
      .toEqual(plainResult(compiler.compile(source, { preserveMarkdown: true, streaming: false })));
  });

  it('reuses completed parser and generated-code prefixes and invalidates edits and renderer options', () => {
    const cached = compiler.createCompiler();
    cached.compile(first, { preserveMarkdown: true });
    const parsed = cached.stats.parsedCharacters;
    cached.compile(first + markdown, { preserveMarkdown: true });
    expect(cached.stats.parsedCharacters - parsed).toBe(markdown.length);
    expect(cached.stats.reusedNodes).toBeGreaterThan(0);
    for (const source of [first.replace('key="a"', 'key="changed"') + second, first.slice(0, 25), first]) {
      expect(plainResult(cached.compile(source, { preserveMarkdown: true })))
        .toEqual(plainResult(compiler.compile(source, { preserveMarkdown: true })));
    }
    const svg = '```svg\n<svg><rect width="2"/></svg>\n```';
    for (const enabled of [false, true, false]) {
      const options = { preserveMarkdown: true, renderSvgFences: enabled };
      expect(plainResult(cached.compile(svg, options))).toEqual(plainResult(compiler.compile(svg, options)));
    }
  });

  it('reuses earlier expressions while appending Markdown and another DIL block; shared state still invalidates both', async () => {
    const cached = createMessageCompiler(), worker = harness.createWorkerHarness();
    const compile = (text: string) => payload(cached.compile(text, { preserveMarkdown: true, streaming: true }));
    worker.createRunner('m', compile(first));
    const initial = worker.latest.stats.regionEvaluations;
    worker.setCompiledDil(compile(first + markdown));
    const afterMarkdown = worker.latest.stats;
    expect(afterMarkdown.regionHits).toBeGreaterThan(0);
    expect(afterMarkdown.regionEvaluations - initial).toBe(1); // Only the new Markdown fragment.
    worker.setCompiledDil(compile(first + markdown + second));
    expect(worker.latest.stats.regionHits).toBeGreaterThan(afterMarkdown.regionHits);
    const compilations = worker.latest.stats.programCompilations;
    worker.trigger(harness.nodes(worker.latest.tree, 'button')[0].p.onClick.__dilFn, []); await worker.flush();
    expect(harness.nodes(worker.latest.tree, 'input')[0].p.value).toBe(2);
    expect(harness.nodes(worker.latest.tree, 'text').map((node: any) => harness.text(node))).toEqual(['2', '2']);
    expect(worker.latest.stats.programCompilations).toBe(compilations); // Events reuse the JS function too.
    expect(worker.messages.filter((m: any) => m.kind === 'failure')).toEqual([]);
  });

  it('treats streamed Markdown as constant data and does not recompile JS or reevaluate the earlier card', () => {
    const cached = createMessageCompiler(), worker = harness.createWorkerHarness();
    for (let i = 0; i < 70; i++) {
      const data = payload(cached.compile(first + markdown + '.'.repeat(i), { preserveMarkdown: true, streaming: true }));
      if (!i) worker.createRunner('m', data); else worker.setCompiledDil(data);
    }
    expect(worker.latest.stats.programCompilations).toBe(1);
    expect(worker.latest.stats.regionHits).toBe(69);
    expect(worker.latest.stats.regionEvaluations).toBe(71); // First card once, Markdown 70 times.
    expect(cached.stats.reusedNodes).toBeGreaterThanOrEqual(69);
  });

  it('does not regenerate the first card when the second card introduces unrelated state', () => {
    const cached = createMessageCompiler();
    cached.compile(first, { preserveMarkdown: true, streaming: true });
    const generated = cached.stats.generatedNodes;
    cached.compile(first + '\n{@body const [other,setOther]=DIL.useState(3)}<card><text>{other}</text></card>', { preserveMarkdown: true, streaming: true });
    expect(cached.stats.reusedNodes).toBe(1);
    expect(cached.stats.generatedNodes - generated).toBe(2);
  });

  it('retries failed pure expressions rather than caching their fallback', () => {
    const cached = createMessageCompiler(), worker = harness.createWorkerHarness();
    const source = '{@body const [n]=DIL.useState(()=>Symbol("x"))}<card><text>{+n}</text></card>';
    for (let i = 0; i < 3; i++) {
      const data = payload(cached.compile(source));
      if (!i) worker.createRunner('m', data); else worker.setCompiledDil(data);
    }
    expect(worker.latest.stats.regionHits).toBe(0);
    expect(worker.latest.stats.regionEvaluations).toBe(3);
    expect(harness.text(worker.latest.tree)).toBe('{+n}');
  });

  it('keeps optimized snapshots identical through every prefix and forward declarations', async () => {
    const source = first + markdown + second + '\n<text>{later}</text>\n{@body const later="arrived"}';
    const cached = createMessageCompiler(), optimized = harness.createWorkerHarness(), original = harness.createWorkerHarness();
    for (let length = 0; length <= source.length; length++) {
      const text = source.slice(0, length), options = { preserveMarkdown: true, streaming: true };
      const a = payload(cached.compile(text, options)), b = payload(compileSource(text, options));
      if (!length) { optimized.createRunner('a', a); original.createRunner('b', b); }
      else { optimized.setCompiledDil(a); original.setCompiledDil(b); }
      expect(JSON.parse(JSON.stringify(optimized.latest.tree)), String(length)).toEqual(JSON.parse(JSON.stringify(original.latest.tree)));
    }
    for (const worker of [optimized, original]) {
      worker.trigger(harness.nodes(worker.latest.tree, 'button')[0].p.onClick.__dilFn, []); await worker.flush();
    }
    expect(JSON.parse(JSON.stringify(optimized.latest.tree))).toEqual(JSON.parse(JSON.stringify(original.latest.tree)));
  });

  it.each([
    '{@body const obj={n:1}}{@body obj.n++}<card><text>{obj.n}</text></card>',
    '{@body let n=1}<card><button onClick={()=>n++}>next</button><text>{n}</text></card>',
    '{@body const calc=()=>7}<card><text>{calc()}</text></card>',
    '{@body const r=DIL.useRef(0)}{@body r.current++}<card><text>{r.current}</text></card>',
    '{@body const o={get value(){return 9}}}<card><text>{o.value}</text></card>',
    '{@body const [out,setOut]=DIL.useState(0)}{@body let n=1}{@body DIL.useEffect(()=>{n=9},[])}<card><button onClick={()=>setOut(n)}>next</button><text>{out}</text></card>',
    '{@body const [n,setN]=DIL.useState(0)}{@body const r=DIL.useRef(null)}{@body if(!r.current)r.current=setN}{@body const held=r.current}<card><text>{held===setN}</text><button onClick={()=>setN(setN.extra)}>next</button></card>',
  ])('keeps uncertain calls, mutable captures, getters and Hook dependencies on the normal path', async source => {
    const cached = createMessageCompiler(), optimized = harness.createWorkerHarness(), original = harness.createWorkerHarness();
    for (const [index, text] of [source, source + markdown, source + markdown + '<text>tail</text>'].entries()) {
      const a = payload(cached.compile(text)), b = payload(compileSource(text));
      if (!index) { optimized.createRunner('a', a); original.createRunner('b', b); }
      else { optimized.setCompiledDil(a); original.setCompiledDil(b); }
      expect(JSON.parse(JSON.stringify(optimized.latest.tree))).toEqual(JSON.parse(JSON.stringify(original.latest.tree)));
    }
    if (harness.nodes(original.latest.tree, 'button').length) {
      await flush();
      for (let i = 0; i < 2; i++) {
        for (const worker of [optimized, original]) { worker.trigger(harness.nodes(worker.latest.tree, 'button')[0].p.onClick.__dilFn, []); await worker.flush(); }
        expect(JSON.parse(JSON.stringify(optimized.latest.tree))).toEqual(JSON.parse(JSON.stringify(original.latest.tree)));
      }
    }
  });

  it('retains DOM, input selection, state and focus across DIL → Markdown → DIL and stream completion', async () => {
    const container = document.createElement('div'); document.body.append(container);
    const view = mount(container, { markdownRenderer: renderMarkdown }); views.push(view);
    view.update({ messageId: 'm', text: first, streaming: true }); await flush();
    const root = container.firstElementChild!.shadowRoot!, card = root.querySelector('.dil-card'), field = root.querySelector('input')!;
    field.value = '7'; field.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    field.focus(); field.setSelectionRange(0, 1);
    for (const text of [first + markdown, first + markdown + second]) {
      view.update({ messageId: 'm', text, streaming: true }); await flush();
      expect(root.querySelector('.dil-card')).toBe(card); expect(root.querySelector('input')).toBe(field);
      expect(field.value).toBe('7'); expect(root.activeElement).toBe(field); expect(field.selectionEnd).toBe(1);
    }
    view.update({ messageId: 'm', text: first + markdown + second, streaming: false }); await flush();
    expect(root.querySelector('input')).toBe(field); expect(view.getState()).toMatchObject({ n: '7' });
    expect(root.querySelector('strong')!.textContent).toBe('Markdown');
    view.update({ messageId: 'another', text: first, streaming: false }); await flush();
    expect(root.querySelector('input')!.value).toBe('1');
  });
});
