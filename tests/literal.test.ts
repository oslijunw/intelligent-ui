import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileSource } from '../src/compiler';
import harness from './worker-harness.cjs';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';

const cases = {
  strong: '**¥{amount.toFixed(2)}** and <AppBlock title="Example"><script>doNotRun()</script></AppBlock>',
  svg: '<svg viewBox="0 0 20 20"><path d="M0 0 L20 20"/></svg>',
  html: '<input value="example"/><script>GenUI.copy("do not execute")</script>',
  sh: '#!/bin/sh\nseats=8\nif [ "$seats" -gt 0 ]; then\n  echo "${seats}" > result.txt\nfi',
  py: 'def main():\n    data = {"seats": 8}\n\n\n    if data["seats"] > 0:\n        print(f"Seats: {data[\'seats\']}")\n    # punctuation must survive\n    []\n    {}',
  markdown: '# Example\n\n```svg\n<svg><rect width="20"/></svg>\n```\n\n**bold** and `{root}`',
  dil: '{@body const [seats,setSeats] = DIL.useState(8)}\n<slider value={seats} onChange={setSeats}/>\n<button onClick={()=>GenUI.copy("sample")}>copy</button>',
};
const payload = (result: ReturnType<typeof compileSource>) => ({ compiledDil: result.code, constants: result.constants, appData: result.appData });
const tickRuns = (text: string) => Math.max(3, ...(text.match(/`+/g) ?? []).map(run => run.length + 1));
const fenceSource = (language: string, code: string) => {
  const fence = '`'.repeat(tickRuns(code)); return `${fence}${language}\n${code}\n${fence}`;
};
const views: ReturnType<typeof mount>[] = [];
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); });

describe('literal code always takes precedence over DIL', () => {
  for (const [language, code] of Object.entries(cases)) {
    it(`${language}: every character prefix is inert, and the complete code is preserved exactly`, () => {
      const source = fenceSource(language, code), worker = harness.createWorkerHarness();
      for (let length = 0; length <= source.length; length++) {
        const result = compileSource(source.slice(0, length));
        if (!length) worker.createRunner(language, payload(result)); else worker.setCompiledDil(payload(result));
        expect(worker.messages.filter((message: any) => message.kind === 'failure' || message.kind === 'action')).toEqual([]);
        expect(harness.nodes(worker.latest?.tree, 'svg')).toHaveLength(0);
        expect(harness.nodes(worker.latest?.tree, 'input')).toHaveLength(0);
        expect(harness.nodes(worker.latest?.tree, 'slider')).toHaveLength(0);
        expect(result.stateKeys).toEqual([]);
      }
      expect(harness.text(worker.latest.tree)).toBe(code);
    }, 30000);

    it(`${language}: rich and both static modes retain code, indentation and punctuation`, async () => {
      for (const mode of ['rich', 'fallback', 'hidden'] as const) {
        const container = document.createElement('div'); document.body.append(container);
        const view = mount(container, { mode }); views.push(view);
        view.update({ messageId: language, text: fenceSource(language, code), streaming: false });
        await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0));
        const root = container.firstElementChild!.shadowRoot!;
        expect(root.querySelector('pre')!.textContent?.replace(/\n$/, '')).toBe(code);
        expect(root.querySelector('script')).toBeNull(); expect(root.querySelector('input')).toBeNull();
      }
    });
  }

  it('indented tilde fences and longer delimiters keep nested Markdown fences literal', () => {
    const code = cases.markdown;
    const source = '  ~~~~markdown\n' + code + '\n  ~~~~~\nAfter';
    const worker = harness.createWorkerHarness(); worker.createRunner('tilde', payload(compileSource(source)));
    expect(harness.nodes(worker.latest.tree, 'pre')[0].c[0].v).toBe(code);
    expect(harness.text(worker.latest.tree)).toContain('After');
    expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(0);
  });

  it('inline single and multi-backtick code spans are inert throughout streaming', () => {
    for (const delimiter of ['`', '``']) {
      const code = '{@body const root = 8} <svg/> ${HOME}', source = `Before ${delimiter}${code}${delimiter} after`;
      const worker = harness.createWorkerHarness();
      for (let length = 0; length <= source.length; length++) {
        const result = compileSource(source.slice(0, length));
        if (!length) worker.createRunner('inline', payload(result)); else worker.setCompiledDil(payload(result));
        expect(result.stateKeys).toEqual([]); expect(harness.nodes(worker.latest?.tree, 'svg')).toHaveLength(0);
      }
      expect(harness.text(worker.latest.tree)).toBe(`Before ${code} after`);
      expect(harness.nodes(worker.latest.tree, 'code')[0].c[0].v).toBe(code);
    }
  });

  it('escaped literal syntax coexists with evaluated DIL expressions', () => {
    const source = '{@body const root = 8}\n<text>literal \\{root}, computed {root}; \\<svg>; a < b; $seats = 8</text>';
    const worker = harness.createWorkerHarness(); worker.createRunner('escape', payload(compileSource(source)));
    expect(harness.text(worker.latest.tree)).toBe('literal {root}, computed 8; <svg>; a < b; $seats = 8');
    expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(0);
  });
});


describe('unfenced JSON documents', () => {
  const documents = [
    '{"name":"demo","enabled":true,"retries":3}',
    '  {\n  "items": [1, null, false, {"nested": "value"}]\n}\n',
    '[1, {"label":"测试"}, true, null]', '{}', '[]',
    JSON.stringify({key: cases.dil, app: cases.strong, fence: '```\n</pre>\n```'}),
    JSON.stringify({[cases.strong]: 'a quoted key cannot execute'}),
  ];
  it.each(documents)('keeps every streaming prefix inert and the final document exact: %s', source => {
    const worker = harness.createWorkerHarness();
    for (let length = 0; length <= source.length; length++) {
      const result = compileSource(source.slice(0, length), {streaming: true});
      if (!length) worker.createRunner('json', payload(result)); else worker.setCompiledDil(payload(result));
      expect(result.appBlocks).toEqual([]); expect(result.stateKeys).toEqual([]);
      expect(worker.messages.filter((m: any) => m.kind === 'failure' || m.kind === 'action')).toEqual([]);
      expect(harness.nodes(worker.latest?.tree, 'slider')).toHaveLength(0);
    }
    const complete = compileSource(source);
    expect(complete.diagnostics).toEqual([]);
    worker.setCompiledDil(payload(complete));
    expect(harness.nodes(worker.latest.tree, 'pre')[0].c[0].v).toBe(source);
  });
  it('shows JSON data in rich and static modes without requiring the model to add fences', async () => {
    const source = documents[0];
    for (const mode of ['rich', 'fallback', 'hidden'] as const) {
      const container = document.createElement('div'); document.body.append(container);
      const view = mount(container, {mode}); views.push(view);
      view.update({messageId:'json', text:source, streaming:false});
      await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0));
      expect(container.firstElementChild!.shadowRoot!.querySelector('pre')!.textContent?.replace(/\n$/, '')).toBe(source);
    }
  });
  it('retains interrupted or malformed JSON instead of rendering an empty result', () => {
    for (const source of ['{"name": "demo",', '{"name":"demo",}', '[{"name":"demo"}']) {
      const worker = harness.createWorkerHarness(); worker.createRunner('incomplete', payload(compileSource(source)));
      expect(harness.nodes(worker.latest.tree, 'pre')[0].c[0].v).toBe(source);
    }
  });
  it('preserves ordinary expressions, Markdown links and native state controls', () => {
    const source = '{@body const [n,setN] = DIL.useState(2)}\n<text>{n + 1} {"hello"}</text>\n[1](https://example.com)\n<button onClick={() => setN(n + 1)}>Next</button>';
    const result = compileSource(source), worker = harness.createWorkerHarness();
    worker.createRunner('native', payload(result));
    expect(result.stateKeys).toEqual(['n']); expect(result.diagnostics).toEqual([]);
    expect(harness.text(worker.latest.tree)).toContain('3 hello');
    expect(harness.nodes(worker.latest.tree, 'button')).toHaveLength(1);
    expect(compileSource('[1](https://example.com)').requiredComponents).not.toContain('pre');
  });
});
