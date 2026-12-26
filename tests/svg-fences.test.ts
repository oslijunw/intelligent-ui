import { afterEach, describe, expect, it, vi } from 'vitest';
import { marked } from 'marked';
import harness from './worker-harness.cjs';
import { compileSource } from '../src/compiler';
import { renderMarkdown } from '../src/markdown';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';

const svg = '<svg viewBox="0 0 900 320" minWidth="720"><rect x="10" y="10" width="160" height="80"/><text x="90" y="50" text-anchor="middle">归属核对</text></svg>';
const fence = (value = svg, language = 'svg') => '```' + language + '\n' + value + '\n```';
const payload = (result: ReturnType<typeof compileSource>) => ({ compiledDil: result.code, constants: result.constants, appData: result.appData });
const views: ReturnType<typeof mount>[] = [];
const flush = async () => { await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
function start(options = {}) {
  const container = document.createElement('div'); document.body.append(container);
  const view = mount(container, options); views.push(view);
  return { view, root: container.firstElementChild!.shadowRoot! };
}
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); });

describe('optional static SVG fences', () => {
  it.each(['native', 'sdk-markdown', 'host-markdown'])('draws SVG through existing factories and keeps surrounding code literal (%s)', async mode => {
    const renderer = mode === 'sdk-markdown' ? renderMarkdown : mode === 'host-markdown'
      ? (node: HTMLElement, source: string) => { node.innerHTML = marked.parse(source) as string; } : undefined;
    const { view, root } = start({ renderSvgFences: true, markdownRenderer: renderer });
    view.update({ messageId: 'drawing', text: '前文\n\n' + fence() + '\n\n后文\n\n' + fence('<svg/>', 'html') }); await flush();
    const drawing = root.querySelector('svg')!;
    expect(drawing.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(drawing.getAttribute('viewBox')).toBe('0 0 900 320');
    expect(drawing.style.minWidth).toBe('720px');
    expect(drawing.querySelector('text')!.textContent).toBe('归属核对');
    expect(drawing.querySelector('text')!.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(root.querySelector('pre')!.textContent?.trim()).toBe('<svg/>');
    expect(root.querySelector('.dil-root')!.textContent).toContain('前文');
    expect(root.querySelector('.dil-root')!.textContent).toContain('后文');
  });

  it.each([false, true])('waits for a complete fence through all streamed prefixes (Markdown=%s)', preserveMarkdown => {
    const source = fence(), worker = harness.createWorkerHarness();
    for (let length = 0; length < source.length; length++) {
      const result = compileSource(source.slice(0, length), { renderSvgFences: true, preserveMarkdown, streaming: true });
      if (!length) worker.createRunner('svg-fence-stream', payload(result)); else worker.setCompiledDil(payload(result));
      expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(0);
    }
    worker.setCompiledDil(payload(compileSource(source, { renderSvgFences: true, preserveMarkdown, streaming: true })));
    expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(1);
    expect(harness.nodes(worker.latest.tree, 'svg-text')).toHaveLength(1);
    expect(worker.messages.filter((message: any) => message.kind === 'failure' || message.kind === 'action')).toEqual([]);
  });

  it('accepts SVG language casing, indented tilde fences, CRLF and longer closing delimiters', () => {
    const source = '  ~~~~SvG\r\n' + svg + '\r\n  ~~~~~\r\nAfter';
    const compiled = compileSource(source, { renderSvgFences: true }), worker = harness.createWorkerHarness();
    worker.createRunner('tilde-svg', payload(compiled));
    expect(compiled.diagnostics).toEqual([]);
    expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(1);
    expect(harness.text(worker.latest.tree)).toContain('After');
  });

  it('keeps braces, Markdown and code spans literal and filters event/resource attributes', async () => {
    const label = '{@body const n=2} {GenUI.issueNewTurn("do not execute")} **原文** `code` $cost';
    const source = fence('<svg><g><!-- comment --><text x="10" y="20" onload="GenUI.copy(1)" fill="url(https://external.test/a)">' + label + '</text></g></svg>');
    const onAction = vi.fn(), { view, root } = start({ renderSvgFences: true, onAction });
    view.update({ messageId: 'literal-svg', text: source }); await flush();
    const text = root.querySelector('svg text')!;
    expect(text.textContent).toBe(label);
    expect(text.hasAttribute('onload')).toBe(false); expect(text.hasAttribute('fill')).toBe(false);
    expect(text.querySelector('strong,code,span,div')).toBeNull();
    expect(onAction).not.toHaveBeenCalled(); expect(view.getState()).toEqual({});
  });

  it.each([
    '<svg><script>GenUI.copy("no")</script></svg>',
    '<svg><AppBlock title="Example"><button>no</button></AppBlock></svg>',
    '<svg><text x={GenUI.copy("no")}>no</text></svg>',
    '<svg><rect width=20/></svg>',
    '<svg><defs/></svg>',
    '<svg/><svg/>',
    'Extra prose <svg/>',
    '<svg><text>not closed</text>',
  ])('retains unsupported or incomplete content as inert source: %s', code => {
    const compiled = compileSource(fence(code), { renderSvgFences: true }), worker = harness.createWorkerHarness();
    worker.createRunner('invalid-svg', payload(compiled));
    expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(0);
    expect(harness.nodes(worker.latest.tree, 'pre')[0].c[0].v).toBe(code);
    expect(compiled.appBlocks).toEqual([]); expect(compiled.stateKeys).toEqual([]);
    expect(worker.messages.filter((message: any) => message.kind === 'failure' || message.kind === 'action')).toEqual([]);
  });

  it('keeps the default, explicit Markdown and fallback modes as source code', async () => {
    for (const [options, format] of [[{}, undefined], [{ renderSvgFences: true }, 'markdown'], [{ renderSvgFences: true, mode: 'fallback' }, undefined]] as const) {
      const { view, root } = start(options);
      view.update({ messageId: 'source-mode', text: fence(), format }); await flush();
      expect(root.querySelector('svg')).toBeNull();
      expect(root.querySelector('pre')!.textContent?.trim()).toBe(svg);
    }
  });

  it('recompiles the current message when toggled without resetting edited state or controls', async () => {
    const source = '{@body const [n,setN]=DIL.useState(1)}<input type="number" value={n} onChange={setN}/>\n' + fence();
    const { view, root } = start(); view.update({ messageId: 'toggle', text: source }); await flush();
    const field = root.querySelector('input')!;
    field.value = '7'; field.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    expect(root.querySelector('pre')).not.toBeNull();
    view.configure({ renderSvgFences: true }); await flush();
    expect(root.querySelector('svg text')!.textContent).toBe('归属核对'); expect(root.querySelector('input')).toBe(field);
    view.configure({ renderSvgFences: false }); await flush();
    expect(root.querySelector('svg')).toBeNull(); expect(root.querySelector('pre')).not.toBeNull();
    expect(root.querySelector('input')).toBe(field); expect(view.getState()).toMatchObject({ n: 7 });
  });

  it('rejects non-boolean settings at both public entry points', () => {
    expect(() => start({ renderSvgFences: 'yes' })).toThrow('renderSvgFences must be a boolean');
    expect(() => compileSource(fence(), { renderSvgFences: 1 as any })).toThrow('renderSvgFences must be a boolean');
  });
});
