import { afterEach, describe, expect, it, vi } from 'vitest';
import { marked } from 'marked';
import harness from './worker-harness.cjs';
import { compileSource } from '../src/compiler';
import { renderMarkdownWithMath } from '../src/math';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';
const views: ReturnType<typeof mount>[] = [];
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); });

async function show(source: string, host = false) {
  const container = document.createElement('div'); document.body.append(container);
  const view = mount(container, host ? { markdownRenderer: (node, text) => { node.innerHTML = marked.parse(text) as string; } } : {});
  views.push(view); view.update({ messageId: 'math', text: source, streaming: false }); await flush();
  return { view, root: container.firstElementChild!.shadowRoot! };
}

describe('mathematics and literal boundaries', () => {
  it.each([false, true])('keeps JSONPath and following SVG labels literal (host=%s)', async host => {
    const source = '<svg viewBox="0 0 400 100"><svg-text x={20} y={30}><tspan x={20} dy={0}>$.customer.province</tspan><tspan x={20} dy={20}>取值：福建 / 其他</tspan></svg-text></svg>'
      + '<text>$.customer_name，$.other_field，$["customer_name"]。</text>'
      + '<text>金额 $12</text><text padding={2}>后续内容</text>';
    expect(compileSource(source).diagnostics).toEqual([]);
    const { root } = await show(source, host);
    expect([...root.querySelectorAll('svg tspan')].map(n => n.textContent)).toEqual(['$.customer.province', '取值：福建 / 其他']);
    expect(root.textContent).toContain('$.customer_name，$.other_field，$["customer_name"]。');
    expect(root.textContent).toContain('金额 $12');
    expect(root.textContent).toContain('后续内容');
    expect(root.querySelector('.katex, .iui-math-fallback')).toBeNull();
  });

  it('keeps every streamed JSONPath prefix from consuming the next SVG tspan', () => {
    const source = '<svg><svg-text><tspan>$.customer.province</tspan><tspan x={20} dy={20}>福建 / 其他</tspan></svg-text></svg><text>After</text>';
    const worker = harness.createWorkerHarness();
    for (let end = 0; end <= source.length; end++) {
      const compiled = compileSource(source.slice(0, end), { streaming: true });
      const data = { compiledDil: compiled.code, constants: compiled.constants, appData: compiled.appData };
      if (!end) worker.createRunner('path-stream', data); else worker.setCompiledDil(data);
      expect(compiled.requiredComponents).not.toContain('math');
      expect(worker.messages.filter((m: any) => m.kind === 'failure')).toEqual([]);
    }
    expect(harness.text(worker.latest.tree)).toBe('$.customer.province福建 / 其他After');
    expect(harness.nodes(worker.latest.tree, 'tspan')).toHaveLength(2);
  });

  it('retains formulas beside JSONPath without interpreting formula contents as components', async () => {
    const source = String.raw`路径 $.customer_name，平方 $x^2$，小数 $.5$，比较 $x<y$。
<text>$\text{<AppBlock app_block_id="literal"><script>throw 1</script></AppBlock>}$</text>`;
    const compiled = compileSource(source);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.appBlocks).toHaveLength(0);
    const { root } = await show(source);
    expect(root.textContent).toContain('$.customer_name');
    expect(root.querySelectorAll('.katex')).toHaveLength(3);
    // The markup-containing TeX is invalid, but must stay literal even in fallback.
    expect(root.querySelector('.iui-math-fallback')?.textContent).toContain('<script>throw 1</script>');
    expect(root.querySelector('script')).toBeNull();
  });

  it.each([false, true])('renders fractions, display math and Markdown emphasis (host=%s)', async host => {
    const source = String.raw`分数 **\(\frac{a}{b}\)** 和 $x^2$。

\[\begin{pmatrix}1&2\\3&4\end{pmatrix}\]

$$\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$$`;
    const { root } = await show(source, host);
    expect(root.querySelectorAll('.katex')).toHaveLength(4);
    expect(root.querySelectorAll('.iui-math-display')).toHaveLength(2);
    expect(root.querySelector('strong .katex')).not.toBeNull();
    expect(root.querySelectorAll('math[xmlns]')).toHaveLength(4);
    expect(root.textContent).not.toContain('IUIFORMULASLOT');
  });

  it('updates an explicit math component from named state without interpreting TeX as DIL', async () => {
    const { root } = await show(String.raw`{@body const [value,setValue] = DIL.useState(2)}
<math tex={String.raw\`y=\frac{${'${value}'}}{3}\`} display/>
<button onClick={()=>setValue(5)}>更新</button>`.replace(/\\`/g, '`'));
    expect(root.querySelector('annotation')?.textContent).toBe(String.raw`y=\frac{2}{3}`);
    root.querySelector('button')!.click(); await flush();
    expect(root.querySelector('annotation')?.textContent).toBe(String.raw`y=\frac{5}{3}`);
  });

  it.each([false, true])('preserves Markdown punctuation boundaries beside formulas (host=%s)', async host => {
    const { root } = await show(String.raw`**例如：**\(x^2-5x+6=0\)，代入 \(a=1,\ b=-5,\ c=6\)：

- **判别式：**$b^2-4ac$。
- *结论：*\(x=2\) 或 \(x=3\)。

## **公式：**\(y=x^2\)

[查看公式 \(x^2\)](https://example.org/math)

\[
x=\frac{5\pm\sqrt{25-24}}{2}
\]`, host);
    expect([...root.querySelectorAll('strong')].map(n => n.textContent)).toEqual(['例如：', '判别式：', '公式：']);
    expect(root.querySelector('em')?.textContent).toBe('结论：');
    expect(root.querySelectorAll('li')).toHaveLength(2);
    expect(root.querySelector('a .katex')).not.toBeNull();
    expect(root.querySelectorAll('.katex')).toHaveLength(8);
    expect(root.textContent).not.toContain('**');
    expect(root.textContent).not.toContain('IUIFORMULASLOT');
    expect(root.textContent).not.toContain('\u27e6');
  });

  it.each([false, true])('keeps code, JSON, escaped delimiters and prices literal (host=%s)', async host => {
    const { root } = await show('价格 $12 / 人，另一个 $20。\\$30。\n\n`\\(\\frac{a}{b}\\)`\n\n```json\n{"formula":"\\\\frac{a}{b}"}\n```', host);
    expect(root.querySelector('.katex')).toBeNull();
    expect(root.textContent).toContain('$12'); expect(root.textContent).toContain('$20');
    expect(root.querySelector('code')?.textContent).toContain(String.raw`\frac{a}{b}`);
    const json = JSON.stringify({ formula: String.raw`\(x^2\)`, content: '<AppBlock>literal</AppBlock>' });
    const compiled = compileSource(json); expect(compiled.appBlocks).toHaveLength(0);
    expect(compiled.requiredComponents).not.toContain('math');
  });

  it('protects every streaming prefix, including DIL and AppBlock text inside a formula', async () => {
    const source = String.raw`公式 \(\text{<AppBlock app_block_id="literal"><script>throw 1</script></AppBlock>}+\frac{a}{b}\)`;
    const worker = harness.createWorkerHarness();
    for (let index = 0; index <= source.length; index++) {
      const compiled = compileSource(source.slice(0, index), { streaming: index < source.length });
      expect(compiled.appBlocks, `prefix ${index}`).toHaveLength(0);
      const payload = { compiledDil: compiled.code, constants: compiled.constants, appData: compiled.appData };
      if (!index) worker.createRunner('stream', payload); else worker.setCompiledDil(payload);
      await worker.flush();
      expect(worker.messages.filter((m: any) => m.kind === 'failure')).toHaveLength(0);
    }
    expect(harness.nodes(worker.latest.tree, 'math')).toHaveLength(1);
  });

  it('preserves incomplete/invalid formulas and the paragraph that follows', async () => {
    const { root } = await show(String.raw`\[\frac{a}{b}

后续段落。

\(\notARealCommand{x}\)`);
    expect(root.textContent).toContain(String.raw`\frac{a}{b}`);
    expect(root.textContent).toContain('后续段落。');
    expect(root.textContent).toContain(String.raw`\notARealCommand{x}`);
    expect(root.querySelector('.iui-loading')).toBeNull();
  });

  it('uses the host sanitizer before inserting trusted math, without enabling TeX links or HTML', () => {
    const node = document.createElement('div'); document.body.append(node);
    renderMarkdownWithMath(node, String.raw`\(\href{javascript:alert(1)}{x}\)`, (el, source) => {
      el.textContent = source;
    });
    expect(node.querySelector('a')).toBeNull();
    expect(node.querySelector('script')).toBeNull();
    expect(node.textContent).not.toContain('IUIFORMULASLOT');
  });
});
