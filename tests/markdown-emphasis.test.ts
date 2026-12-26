import { afterEach, describe, expect, it, vi } from 'vitest';
import { Marked } from 'marked';
import { renderMarkdown } from '../src/markdown';
import { renderMarkdownWithMath } from '../src/math';
import { compileSource } from '../src/compiler';
import harness from './worker-harness.cjs';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { createMarkdownEmphasis, mount } from '../src/index';

const markdown = new Marked(createMarkdownEmphasis());
const views: ReturnType<typeof mount>[] = [];
const flush = async () => { await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); });

const cases: [string, string[], string[]][] = [
  ['这里区分了**“定时器已注册”和“定时器任务已就绪”**，没有把 `setTimeout` 的注册调用当作 B 回调。', ['“定时器已注册”和“定时器任务已就绪”'], []],
  ...['“重点”', '"重点"', '（重点）', '(重点)', '【重点】', '《重点》', '¥100', '10%', '10％', '完成✅', '😀完成'].map(text => [`正文**${text}**后文`, [text], []] as [string, string[], string[]]),
  ['**注意：**next **另一项：**more', ['注意：', '另一项：'], []],
  ['正文**带“引号”**后文', ['带“引号”'], []],
  ['正文***“重点”***后文', ['“重点”'], ['“重点”']],
  ['正文*“重点”*后文', [], ['“重点”']],
  ['这是**很*重要*的内容**。', ['很重要的内容'], ['重要']],
  ['正文**第一行\n第二行**结束', ['第一行\n第二行'], []],
  ['正文**`a ** b`**后文', ['a ** b'], []],
  ['正文**[重点](https://example.org)**后文', ['重点'], []],
  ['⚠️ **当前超支 ¥3。 **总费用', ['当前超支 ¥3。 '], []],
  ['这里\\*\\*“字面”\\*\\*。', [], []],
  ['这里 `**“代码”**`。', [], []],
  ['正文**“尚未闭合', [], []],
  ['x*y + 2 / file_name_demo / file__name__demo', [], []],
  ['**one** **two**', ['one', 'two'], []],
  ['***first* second**', ['first second'], ['first']],
];

async function show(source: string, mode: string) {
  const node = document.createElement('div'); document.body.append(node);
  if (mode === 'native') {
    const view = mount(node); views.push(view);
    view.update({ messageId: 'emphasis', text: `<text>${source}</text>` }); await flush();
    return node.firstElementChild!.shadowRoot!.querySelector('.dil-root')!;
  }
  if (mode === 'host') renderMarkdownWithMath(node, source, (el, text) => { el.innerHTML = markdown.parse(text, { async: false }); });
  else renderMarkdown(node, source);
  return node;
}

describe.each(['native', 'static', 'host'])('consistent emphasis in %s text', mode => {
  it.each(cases)('renders %s', async (source, strong, em) => {
    const root = await show(source, mode);
    expect([...root.querySelectorAll('strong')].map(n => n.textContent)).toEqual(strong);
    expect([...root.querySelectorAll('em')].map(n => n.textContent)).toEqual(em);
    if (source.includes('`a ** b`')) expect(root.querySelector('strong code')?.textContent).toBe('a ** b');
    if (source.includes('https://')) expect(root.querySelector<HTMLAnchorElement>('strong a')?.href).toBe('https://example.org/');
  });

  it('keeps formulas inside emphasis and quoted code literal', async () => {
    const root = await show('公式**“\\(x^2\\)”**后文；**例如：**\\(x=2\\)。代码 `**\\(x^2\\)**`。', mode);
    expect(root.querySelectorAll('.katex')).toHaveLength(2);
    expect(root.querySelector('strong .katex')).not.toBeNull();
    expect(root.querySelectorAll('strong')[1].textContent).toBe('例如：');
    expect(root.querySelector('code')?.textContent).toBe(String.raw`**\(x^2\)**`);
    expect(root.textContent).not.toContain('IUIFORMULASLOT');
  });
});

it('streams nested emphasis without consuming code or executing dynamic string content', () => {
  const source = '{@body const value = "**not markup**"}\n<text>正文***“重点”***，**`a ** b`**与**{value}**。</text>';
  const worker = harness.createWorkerHarness();
  for (let length = 0; length <= source.length; length++) {
    const result = compileSource(source.slice(0, length), { streaming: length < source.length });
    const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
    if (!length) worker.createRunner('emphasis-stream', payload); else worker.setCompiledDil(payload);
    expect(worker.messages.filter((m: any) => m.kind === 'failure' || m.kind === 'action')).toEqual([]);
  }
  expect(harness.nodes(worker.latest.tree, 'bold')).toHaveLength(3);
  expect(harness.nodes(worker.latest.tree, 'markdown-em')).toHaveLength(1);
  expect(harness.text(worker.latest.tree)).toBe('正文“重点”，a ** b与**not markup**。');
});
