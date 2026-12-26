import { afterEach, describe, expect, it, vi } from 'vitest';
import { marked } from 'marked';
import harness from './worker-harness.cjs';
import { compileSource } from '../src/compiler';
import { renderMarkdown } from '../src/markdown';
import compiler from '../vendor/dil/compiler/index.js';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';

const views: ReturnType<typeof mount>[] = [];
const flush = async () => { await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
const markdown = '| Name | Value |\n| --- | --- |\n| A | 8 |\n\n[link](https://example.org)\n\n```python\nif data:\n    print({"a": 8})\n```';
const create = (renderer: (node: HTMLElement, text: string) => void | (() => void), options = {}) => {
  const container = document.createElement('div'); document.body.append(container);
  const view = mount(container, { ...options, markdownRenderer: renderer }); views.push(view);
  return { view, root: container.firstElementChild!.shadowRoot! };
};
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); });

describe('trusted Markdown renderer alongside interactive DIL', () => {
  it('renders every prefix of literal Markdown synchronously without a sandbox', () => {
    const compile = vi.spyOn(compiler, 'compile');
    const before = harness.instances.length;
    const { view, root } = create(renderMarkdown);
    const text = '# Answer\n\n**Plain** `code {x}`\n\n```dil\n{@body const secret = 8}\n<card>{secret}</card>\n```';
    for (let length = 0; length <= text.length; length++) {
      view.update({ messageId: 'plain', text: text.slice(0, length), streaming: true });
      expect(harness.instances).toHaveLength(before);
      expect(root.querySelector('[data-iui-loading]')).toBeNull();
    }
    view.update({ messageId: 'plain', text, streaming: false });
    expect(root.querySelector('strong')!.textContent).toBe('Plain');
    expect(root.querySelector('pre')!.textContent).toContain('{@body const secret = 8}');
    expect(compile).not.toHaveBeenCalled(); compile.mockRestore();
  });

  it('switches prose to interactive rendering and retains edited controls through stream completion', async () => {
    const before = harness.instances.length;
    const { view, root } = create(renderMarkdown);
    view.update({ messageId: 'mixed', text: '**Intro**', streaming: true });
    expect(root.querySelector('strong')!.textContent).toBe('Intro');
    expect(harness.instances).toHaveLength(before);
    const source = '**Intro**\n{@body const [name,setName]=DIL.useState("A")}\n<input value={name} onChange={setName}/>';
    view.update({ messageId: 'mixed', text: source, streaming: true }); await flush();
    expect(harness.instances).toHaveLength(before + 1);
    const input = root.querySelector('input')!;
    input.focus(); input.value = 'edited'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    view.update({ messageId: 'mixed', text: source + '\nDone', streaming: true }); await flush();
    view.update({ messageId: 'mixed', text: source + '\nDone', streaming: false }); await flush();
    expect(root.querySelector('input')).toBe(input);
    expect(root.activeElement).toBe(input);
    expect(input.value).toBe('edited');
    expect(view.getState()).toMatchObject({ name: 'edited' });
    expect(harness.instances).toHaveLength(before + 1);
  });

  it('preserves complete rendering strategy for plain Markdown', () => {
    const { view, root } = create(renderMarkdown, { renderStrategy: 'complete' });
    view.update({ messageId: 'complete', text: '**Answer**', streaming: true });
    expect(root.querySelector('strong')).toBeNull();
    expect(root.querySelector('[data-iui-loading]')).not.toBeNull();
    view.update({ messageId: 'complete', text: '**Answer**', streaming: false });
    expect(root.querySelector('strong')!.textContent).toBe('Answer');
    expect(root.querySelector('[data-iui-loading]')).toBeNull();
  });

  it.each(['native', 'sdk-markdown', 'host-markdown'])('treats indented multiline button labels as inline content with working events (%s)', async mode => {
    const container = document.createElement('div'); document.body.append(container);
    const renderer = mode === 'sdk-markdown' ? renderMarkdown : mode === 'host-markdown'
      ? (node: HTMLElement, source: string) => { node.innerHTML = marked.parse(source) as string; } : undefined;
    const view = mount(container, { markdownRenderer: renderer }); views.push(view);
    const source = `{@body const [n,setN]=DIL.useState(0)}
<button>以所选方案继续只读核对</button>
<button onClick={()=>setN(n+1)}>
    以所选方案继续只读核对
  </button>
<button onClick={()=>setN(n+1)}>
    <span>**核对** \`方案\` {n}</span>
    {#if n>0}已点击{/if}
  </button>
<card>
    正文中的缩进代码
</card>
\`\`\`text
    显式代码块
\`\`\``;
    view.update({ messageId: 'button-indent', text: source, streaming: true }); await flush();
    const root = container.firstElementChild!.shadowRoot!;
    const buttons = root.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    expect(buttons[1].textContent!.trim()).toBe(buttons[0].textContent);
    expect(buttons[2].querySelector('strong')!.textContent).toBe('核对');
    expect(buttons[2].querySelector('code')!.textContent).toBe('方案');
    expect(root.querySelector('button pre,button .iui-markdown,button p,button ul')).toBeNull();
    expect([...root.querySelectorAll('pre')].some(node => node.textContent!.includes('显式代码块'))).toBe(true);
    if (renderer) expect(root.querySelector('.dil-card pre')!.textContent).toContain('正文中的缩进代码');
    buttons[1].click(); await flush();
    expect(buttons[2].textContent).toContain('方案 1'); expect(buttons[2].textContent).toContain('已点击');
    view.update({ messageId: 'button-indent', text: source, streaming: false }); await flush();
    expect(root.querySelectorAll('button')[1]).toBe(buttons[1]);
    buttons[2].click(); await flush();
    expect(view.getState()).toMatchObject({ n: 2 });
    expect(root.querySelector('button pre,button .iui-markdown')).toBeNull();
  });

  it('keeps indented button labels inline through every streamed prefix', () => {
    const source = '<button>\n    <span>**继续**</span>\n    以所选方案继续只读核对\n  </button>';
    const worker = harness.createWorkerHarness();
    for (let length = 0; length <= source.length; length++) {
      const result = compileSource(source.slice(0, length), { preserveMarkdown: true, streaming: true });
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!length) worker.createRunner('button-indent-prefix', payload); else worker.setCompiledDil(payload);
      expect(harness.nodes(worker.latest.tree, 'markdown-fragment')).toHaveLength(0);
      expect(harness.nodes(worker.latest.tree, 'pre')).toHaveLength(0);
    }
    expect(harness.text(worker.latest.tree)).toContain('以所选方案继续只读核对');
    expect(worker.messages.filter((message: any) => message.kind === 'failure')).toEqual([]);
  });

  it.each([false, true])('keeps failed prose literal in headings, lists, tables and components (host=%s)', async host => {
    const container = document.createElement('div'); document.body.append(container);
    const view = mount(container, host ? { markdownRenderer: (node, source) => { node.innerHTML = marked.parse(source) as string; } } : {});
    views.push(view);
    const source = `## 四、需要确认\n\n{|请确认第二条宽带。|}\n\n## 五、我的建议\n\n- 前文 {missing.name} 后文\n\n<card><text>保留 {|<img src="x" onerror="alert(1)"> **原文**|}</text><button>继续</button></card>`;
    view.update({ messageId: 'body-recovery', text: source }); await flush();
    const root = container.firstElementChild!.shadowRoot!;
    expect(root.querySelector('.dil-root')!.textContent).toContain('四、需要确认');
    expect(root.querySelector('.dil-root')!.textContent).toContain('{|请确认第二条宽带。|}');
    expect(root.querySelector('li')!.textContent).toBe('前文 {missing.name} 后文');
    expect(root.querySelector('.dil-card')!.textContent).toBe('保留 {|<img src="x" onerror="alert(1)"> **原文**|}继续');
    expect(root.querySelector('img,script')).toBeNull();
    expect(root.querySelector('.dil-card strong')).toBeNull();
    if (host) {
      view.update({ messageId: 'mixed-table', text: '| 项目 | 状态 |\n|---|---|\n| 测试 | {|原文|} / {missing.name} |' }); await flush();
      expect(root.querySelector('[role="table"]')!.textContent).toContain('{|原文|} / {missing.name}');
    }
  });

  it('escapes invalid body text in static fallback, including table punctuation and embedded HTML', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; }, { mode: 'fallback' });
    const fragment = '{|<img src="x" onerror="alert(1)"> **原文** &copy;|}';
    view.update({ messageId: 'static-recovery', text: `前文 ${fragment} 后文` }); await flush();
    expect(root.querySelector('.dil-root')!.textContent?.trim()).toBe(`前文 ${fragment} 后文`);
    expect(root.querySelector('img,strong,script')).toBeNull();
    view.update({ messageId: 'static-table', text: `|项目|状态|\n|---|---|\n|测试|${fragment}|` }); await flush();
    expect(root.querySelector('.dil-root')!.textContent).toContain(fragment);
    expect(root.querySelector('img,strong,script')).toBeNull();
  });

  it('retains working controls around failed expressions and recovers a value when state changes', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    const source = '{@body const [n,setN]=DIL.useState(0)}<card><text>前 {n===0?missing.name:n} 后</text><button onClick={()=>setN(n+1)}>增加</button><input value={n} onChange={setN}/></card>';
    view.update({ messageId: 'state-recovery', text: source, streaming: true }); await flush();
    const input = root.querySelector('input'), button = root.querySelector('button');
    expect(root.querySelector('.dil-card')!.textContent).toContain('前  后');
    view.update({ messageId: 'state-recovery', text: source, streaming: false }); await flush();
    expect(root.querySelector('.dil-card')!.textContent).toContain('前 {n===0?missing.name:n} 后');
    expect(root.querySelector('input')).toBe(input); expect(root.querySelector('button')).toBe(button);
    button!.click(); await flush();
    expect(root.querySelector('.dil-card')!.textContent).toContain('前 1 后');
    expect(root.querySelector('input')).toBe(input); expect(view.getState()).toMatchObject({ n: 1 });
  });

  it.each([false, true])('preserves text semantics through conditions and loops (host=%s)', async host => {
    const container = document.createElement('div'); document.body.append(container);
    const view = mount(container, host ? { markdownRenderer: (node, source) => { node.innerHTML = marked.parse(source) as string; } } : {});
    views.push(view);
    view.update({ messageId: 'text-branches', text: '<text>{#if true}1. **第一项**<br/>{/if}{#each [2,3] as n}{n}. 后续项<br/>{/each}</text>' }); await flush();
    const root = container.firstElementChild!.shadowRoot!;
    expect(root.querySelectorAll('ol, ul, li, .iui-markdown')).toHaveLength(0);
    expect(root.querySelectorAll('br')).toHaveLength(3);
    expect(root.textContent).toContain('1. 第一项');
    expect(root.textContent).toContain('2. 后续项');
  });

  it('still renders explicit lists and container Markdown as lists', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    view.update({ messageId: 'real-lists', text: '<list marker="number"><list-item><text>第一项</text></list-item><list-item><text>第二项</text></list-item></list>\n<card>\n1. Markdown 一项\n2. Markdown 二项\n</card>' }); await flush();
    expect(root.querySelectorAll('ol')).toHaveLength(2);
    expect(root.querySelectorAll('li')).toHaveLength(4);
  });

  it.each(['<br/>', '<br>', '<br />'])('renders numbered entries separated by %s as ordinary text', async separator => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    const source = '<text>1. **有效 Token**：安全配置。' + separator
      + '2. **客户端兼容性与网络**：确认支持 SSE。' + separator
      + '3. **传输安全**：确认 HTTPS 入口。</text>';
    view.update({ messageId: 'compact-list', text: source, streaming: true }); await flush();
    expect(root.querySelectorAll('ol, ul')).toHaveLength(0);
    expect(root.textContent).toContain('3. ');
    expect(root.querySelectorAll('br')).toHaveLength(2);
    expect([...root.querySelectorAll('strong')].map(node => node.textContent)).toEqual(['有效 Token', '客户端兼容性与网络', '传输安全']);
    view.update({ messageId: 'compact-list', text: source, streaming: false }); await flush();
    expect(root.textContent).toContain('3. ');
  });

  it('preserves ordinary breaks, literal code and component boundaries', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    view.update({ messageId: 'breaks', text: '<text>第一行<br/>第二行</text><text>1. 项目<br/>补充说明</text><text>`1. literal<br/>2. code`</text><text>1. 项目<br/><button>2. 操作</button></text>' }); await flush();
    expect(root.querySelectorAll('br')).toHaveLength(3);
    expect(root.querySelector('code')!.textContent).toBe('1. literal<br/>2. code');
    expect(root.querySelector('button')!.textContent).toBe('2. 操作');
  });

  it('keeps expressions reactive without treating numbered or bullet text as lists', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    view.update({ messageId: 'dynamic-list', text: '{@body const [n,setN] = DIL.useState(1)}<button onClick={() => setN(n+1)}>增加</button><text>1. **{n}** 次<br/>2. 第二项<br/>3. 第三项</text><text>- 一项<br/>- 另一项</text>' }); await flush();
    expect(root.querySelectorAll('ol, ul')).toHaveLength(0);
    expect(root.textContent).toContain('3. ');
    expect(root.textContent).toContain('- 一项');
    expect(root.querySelectorAll('br')).toHaveLength(3);
    root.querySelector('button')!.click(); await flush();
    expect(root.querySelector('strong')!.textContent).toBe('2');
  });

  it('accepts every streamed prefix of a list with HTML breaks', () => {
    const source = '<text>1. **Token** 配置<br/>2. `SSE` 连接<br/>3. 验证</text>';
    const worker = harness.createWorkerHarness();
    for (let length = 0; length <= source.length; length++) {
      const result = compileSource(source.slice(0, length), { preserveMarkdown: true, streaming: true });
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!length) worker.createRunner('list-break-stream', payload); else worker.setCompiledDil(payload);
    }
    expect(worker.messages.filter((m: any) => m.kind === 'failure' || (m.kind === 'response' && !m.ok))).toEqual([]);
    expect(harness.nodes(worker.latest.tree, 'markdown-fragment')).toHaveLength(0);
    expect(harness.nodes(worker.latest.tree, 'br')).toHaveLength(2);
  });

  it('renders tables and code in conditional branches through switching and history recovery', async () => {
    const renderer = (node: HTMLElement, source: string) => { node.innerHTML = marked.parse(source) as string; };
    const source = `{@body const [tab,setTab] = DIL.useState("api")}
<button onClick={() => setTab("api")}>API</button><button onClick={() => setTab("mcp")}>MCP</button>
{#if tab === "api"}
### API 接入
1. 配置地址。
2. 验证接口。

| 配置 | 当前页面信息 |
|---|---|
| 服务地址 | \`https://example.org\` |
| 请求头 | \`Schema\` |

**尚未验证连通性**
{:else}
### MCP 接入
\`\`\`json
{"headers":{"Schema":"demo"}}
\`\`\`
{/if}`;
    const { view, root } = create(renderer);
    view.update({ messageId: 'branches', text: source, streaming: true }); await flush();
    expect(root.querySelectorAll('table tbody tr')).toHaveLength(2);
    expect(root.querySelector('table code')!.textContent).toBe('https://example.org');
    expect(root.querySelectorAll('ol li')).toHaveLength(2);
    expect(root.querySelector('strong')!.textContent).toBe('尚未验证连通性');
    const buttons = root.querySelectorAll('button');
    buttons[1].click(); await flush();
    expect(root.querySelector('table')).toBeNull();
    expect(root.querySelector('pre code')!.textContent).toContain('"Schema":"demo"');
    view.update({ messageId: 'branches', text: source, streaming: false }); await flush();
    expect(view.getState()).toMatchObject({ tab: 'mcp' });
    buttons[0].click(); await flush();
    expect(root.querySelectorAll('table tbody tr')).toHaveLength(2);
    const history = create(renderer);
    history.view.update({ messageId: 'history-branches', text: source }); await flush();
    expect(history.root.querySelectorAll('table tbody tr')).toHaveLength(2);
  });

  it('preserves block Markdown inside nested containers and loops without wrapping inline labels', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    view.update({ messageId: 'nested', text: `{@body const items = [1,2]}
<card><button>**打开**</button><text>行内 \`code\`</text>
{#each items as item}
<card><text>{item}</text>
{#if item > 0}
| Key | Value |
| --- | --- |
| A | \`literal\` |
{/if}
</card>
{/each}
</card>` }); await flush();
    expect(root.querySelectorAll('table')).toHaveLength(2);
    expect(root.querySelectorAll('table code')).toHaveLength(2);
    expect(root.querySelector('button strong')!.textContent).toBe('打开');
    expect(root.querySelector('button p')).toBeNull();
    expect(root.textContent).not.toContain('| ---');
  });

  it('keeps nested mixed tables scoped to their branch with working expressions and events', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    const source = `{@body const [n,setN] = DIL.useState(1)}
| Outside | Value |
| --- | --- |
| A | plain |

<card>
{#if n > 0}
| Inside | Value |
| --- | --- |
| Count | **{n}** |
| Action | <button onClick={() => setN(n+1)}>增加</button> |
{/if}
</card>`;
    view.update({ messageId: 'nested-mixed', text: source }); await flush();
    expect(root.querySelectorAll('table')).toHaveLength(1);
    const table = root.querySelector('.dil-card [role="table"]')!;
    expect(table.querySelectorAll('[role="row"]')).toHaveLength(3);
    expect(table.textContent).not.toContain('Outside');
    table.querySelector('button')!.click(); await flush();
    expect(table.querySelector('strong')!.textContent).toBe('2');
  });

  it('keeps every streamed nested table prefix valid and excludes branch delimiters from Markdown', () => {
    const source = '{@body const tab = "api"}\n{#if tab === "api"}\n<card>\n| Key | Value |\n| --- | --- |\n| A | `code` |\n</card>\n{:else}\nHidden\n{/if}';
    const worker = harness.createWorkerHarness();
    for (let length = 0; length <= source.length; length++) {
      const result = compileSource(source.slice(0, length), { preserveMarkdown: true, streaming: true });
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!length) worker.createRunner('nested-stream', payload); else worker.setCompiledDil(payload);
      for (const span of harness.nodes(worker.latest?.tree, 'markdown-fragment')) {
        expect(span.p.source).not.toMatch(/\{[#:/@]|<\/?card>/);
      }
    }
    expect(worker.messages.filter((m: any) => m.kind === 'failure' || (m.kind === 'response' && !m.ok))).toEqual([]);
    expect(harness.nodes(worker.latest.tree, 'markdown-fragment')[0].p.source).toContain('| A | `code` |');
  });

  it('keeps references, badges, links, buttons and expressions inside their GFM cells', async () => {
    const referenceClick = vi.fn(), referencePreview = vi.fn();
    const options = { renderers: { 'object-ref': (props: any) => {
      const node = document.createElement('button');
      const update = (next: any) => { node.textContent = '@' + next.name; };
      node.onclick = () => referenceClick(props.objectId);
      node.onmouseenter = () => referencePreview(props.objectId);
      update(props); return { node, update, childHost: null, destroy() {} };
    } } };
    const renderer = (node: HTMLElement, source: string) => { node.innerHTML = marked.parse(source) as string; };
    const { view, root } = create(renderer, options);
    const source = `{@body const [count,setCount] = DIL.useState(2)}
Before **table**.

| 检查项 | 当前配置 | 结论 |
| --- | :---: | ---: |
| 场景 | 全省 | 未分区 |
| 对象 | 一处引用 | 草稿 |
| 副卡规则 | <object-ref kind="Rule" objectId="rule-1" version={1} name="副卡数量上限"/> 版本 1 | <badge>待确认</badge> |
| 取数绑定 | <object-ref kind="Binding" objectId="binding-1" version={1} name="办理后副卡总数"/> 已登记 | <link href="https://example.org/details">详情</link> |
| 生效方式 | <button onClick={() => setCount(count+1)}>增加</button> **{count} 张** | 草稿 |
| 营业厅 | <object-ref kind="MessageSchema" objectId="schema-1" version={1} name="订购报文"/> | 未登记 |

After table.
<card>Standalone card</card>`;
    view.update({ messageId: 'mixed-table', text: source, streaming: true }); await flush();
    const table = root.querySelector('[role="table"]')!;
    expect(table.querySelectorAll('[role="row"]')).toHaveLength(7);
    expect(table.querySelectorAll('[role="cell"]')).toHaveLength(21);
    const references = [...table.querySelectorAll('button')].filter(node => node.textContent!.startsWith('@'));
    expect(references).toHaveLength(3);
    references[0].click(); references[0].dispatchEvent(new MouseEvent('mouseenter'));
    expect(referenceClick).toHaveBeenCalledWith('rule-1'); expect(referencePreview).toHaveBeenCalledWith('rule-1');
    expect(table.querySelector('a')!.textContent).toBe('详情');
    expect(table.querySelector('.dil-badge')!.textContent).toBe('待确认');
    const button = [...table.querySelectorAll('button')].find(node => node.textContent === '增加')!;
    button.click(); await flush(); expect(table.querySelector('strong')!.textContent).toBe('3 张');
    view.update({ messageId: 'mixed-table', text: source + '\nFinished.', streaming: false }); await flush();
    expect(root.querySelector('[role="table"]')).toBe(table);
    expect([...table.querySelectorAll('button')]).toContain(button);
    expect(root.textContent).not.toContain('|');
    expect(root.textContent).toContain('Before table.'); expect(root.textContent).toContain('After table.');
    expect(table.textContent).not.toContain('Standalone card');
    expect((table.querySelectorAll('[role="cell"]')[1] as HTMLElement).style.textAlign).toBe('center');
    expect((table.querySelectorAll('[role="cell"]')[2] as HTMLElement).style.textAlign).toBe('right');
    const recovered = create(renderer, options);
    recovered.view.update({ messageId: 'history', text: source, streaming: false }); await flush();
    expect(recovered.root.querySelectorAll('[role="row"]')).toHaveLength(7);
    expect(recovered.root.querySelector('[role="table"] strong')!.textContent).toBe('2 张');
  });

  it('keeps literal component samples, escaped pipes and multiple mixed tables intact', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    const source = 'Before\n\n| Key | Value |\n| --- | --- |\n| <badge>A</badge> | `a|b <button>literal</button>` and x\\|y |\n\nBetween **tables**.\n\n| Key | Value |\n| --- | --- |\n| B | <badge>B</badge> |\n\nAfter';
    view.update({ messageId: 'multiple', text: source.replace(/\n/g, '\r\n') }); await flush();
    expect(root.querySelectorAll('[role="table"]')).toHaveLength(2);
    expect(root.querySelectorAll('[role="row"]')).toHaveLength(4);
    expect(root.querySelectorAll('button')).toHaveLength(0);
    expect(root.querySelector('code')!.textContent).toBe('a|b <button>literal</button>');
    expect(root.textContent).toContain('and x|y'); expect(root.textContent).toContain('Between tables.');
    expect(root.textContent).toContain('Before'); expect(root.textContent).toContain('After');
  });

  it('compiles every streamed mixed-table prefix without losing completed components', () => {
    const source = '{@body const n = 2}\n| Key | Value |\n| --- | --- |\n| A | <badge>Ready</badge> |\n| B | <button onClick={() => {}}>Go</button> {n} |\n\nDone';
    const worker = harness.createWorkerHarness();
    for (let i = 0; i <= source.length; i++) {
      const result = compileSource(source.slice(0, i), { preserveMarkdown: true, streaming: true });
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!i) worker.createRunner('mixed-prefix', payload); else worker.setCompiledDil(payload);
      expect(worker.messages.filter((m: any) => m.kind === 'failure' || (m.kind === 'response' && !m.ok))).toEqual([]);
      if (i >= source.indexOf('</badge>') + '</badge>'.length) {
        expect(harness.nodes(worker.latest.tree, 'badge')).toHaveLength(1);
        expect(harness.nodes(worker.latest.tree, 'table')).toHaveLength(1);
      }
      expect(harness.text(worker.latest.tree)).not.toContain('<button');
    }
    expect(harness.nodes(worker.latest.tree, 'table-row')).toHaveLength(3);
    expect(harness.nodes(worker.latest.tree, 'button')).toHaveLength(1);
  });

  it('leaves standalone components after a table outside its cells without a blank line', async () => {
    const { view, root } = create((node, source) => { node.innerHTML = marked.parse(source) as string; });
    view.update({ messageId: 'boundary', text: '| Key | Value |\n| --- | --- |\n| A | <badge>Ready</badge> |\n<card>Standalone</card>' });
    await flush();
    expect(root.querySelectorAll('[role="row"]')).toHaveLength(2);
    expect(root.querySelector('[role="table"]')!.textContent).not.toContain('Standalone');
    expect(root.querySelector('.dil-card')!.textContent).toBe('Standalone');
  });

  it.each([false, true])('keeps list items intact around code, emphasis and dynamic values (host=%s)', async host => {
    const container = document.createElement('div'); document.body.append(container);
    const view = mount(container, host ? { markdownRenderer: (node, source) => { node.innerHTML = marked.parse(source) as string; } } : {});
    views.push(view);
    view.update({ messageId: 'list', text: '{@body const n = 3}\n- **`setTimeout` 延后执行**：输出 `B`。\n- 合计 **{n} 次**，调用 `run()`。' });
    await flush(); const root = container.firstElementChild!.shadowRoot!;
    const items = root.querySelectorAll('li, [data-d-component="list-item"]');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toBe('setTimeout 延后执行：输出 B。');
    expect(items[0].querySelector('strong code')).not.toBeNull();
    expect(items[1].textContent).toBe('合计 3 次，调用 run()。');
    expect(root.textContent).not.toContain('**');
  });
  it('renders hard line breaks, links and emphasis inside text while retaining expression nodes', async () => {
    const { view, root } = create((node, source) => { node.textContent = source; });
    const source = `{@body const [n,setN] = DIL.useState(12)}
<input type="number" value={n} onChange={setN}/>
<text>{n} 人 · 3 天 2 晚  \n总费用 **¥{n*100}**  \n来源：([官网 {n}](https://example.org/a_(b)?x=1&y=2))</text>
<text>**找房时优先问：**6 间双人房，*休息空间*。 [不安全](javascript:alert(1))</text>`;
    view.update({ messageId: 'inline', text: source }); await flush();
    expect(root.querySelectorAll('br')).toHaveLength(2);
    const link = root.querySelector('a[href]')!;
    expect(link.getAttribute('href')).toBe('https://example.org/a_(b)?x=1&y=2'); expect(link.textContent).toBe('官网 12');
    expect(root.querySelector('a:not([href])')!.textContent).toBe('不安全');
    expect(root.querySelector('em')!.textContent).toBe('休息空间');
    expect([...root.querySelectorAll('strong')].map(n => n.textContent)).toEqual(['¥1200', '找房时优先问：']);
    const input = root.querySelector('input')!; input.value = '8'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    expect(link.textContent).toBe('官网 8'); expect(root.querySelectorAll('br')).toHaveLength(2);
    expect(root.querySelector('strong')!.textContent).toBe('¥800');
  });

  it('keeps code and evaluated strings literal while every streamed link/break prefix compiles', () => {
    const source = '{@body const value = "[not a link](https://fake.test) **literal**"}\n<text>**{value}**  \n[来源](https://example.org/a_(b)) `**code** [literal](https://code.test)`</text>';
    const worker = harness.createWorkerHarness();
    for (let i = 0; i <= source.length; i++) {
      const result = compileSource(source.slice(0, i));
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!i) worker.createRunner('inline-prefix', payload); else worker.setCompiledDil(payload);
      expect(worker.messages.filter((m: any) => m.kind === 'failure' || (m.kind === 'response' && !m.ok))).toEqual([]);
    }
    expect(harness.nodes(worker.latest.tree, 'link')).toHaveLength(1);
    expect(harness.nodes(worker.latest.tree, 'code')[0].c[0].v).toContain('[literal]');
    expect(harness.text(worker.latest.tree)).toContain('[not a link](https://fake.test) **literal**');
  });

  it('pairs strong markers around computed amounts in prose and components and keeps values reactive', async () => {
    const { view, root } = create((node, source) => { node.textContent = source; });
    const source = `{@body const [amount,setAmount] = DIL.useState(508.67)}
<input type="number" value={amount} onChange={setAmount}/>
<card><text>人均：**¥{amount.toFixed(2)}**</text><text>⚠️ **当前选择超支 ¥{amount.toFixed(2)}。 **总费用包含备用金。</text></card>
不参加付费活动，比参加方案少支出 **¥{(amount*2).toFixed(2)}**，其中包含备用金。`;
    view.update({ messageId: 'bold', text: source, streaming: true }); await flush();
    expect([...root.querySelectorAll('strong')].map(node => node.textContent)).toEqual(['¥508.67', '当前选择超支 ¥508.67。 ', '¥1017.34']);
    expect(root.querySelector('.dil-root')!.textContent).not.toContain('**');
    const strong = root.querySelector('strong'), field = root.querySelector('input')!;
    field.value = '100'; field.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    expect(root.querySelector('strong')).toBe(strong); expect(strong!.textContent).toBe('¥100.00');
    view.update({ messageId: 'bold', text: source + '\nMore', streaming: false }); await flush();
    expect(root.querySelector('input')).toBe(field); expect(strong!.textContent).toBe('¥100.00');
  });

  it('every dynamic strong prefix compiles without interpreting expression values as markup', () => {
    const source = '{@body const amount = "<script>not markup</script>"}\n<text>金额 **¥{amount}**，余额 **{2+3}**。</text>';
    const worker = harness.createWorkerHarness();
    for (let i = 0; i <= source.length; i++) {
      const result = compileSource(source.slice(0, i));
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!i) worker.createRunner('strong-stream', payload); else worker.setCompiledDil(payload);
      expect(worker.messages.filter((message: any) => message.kind === 'failure')).toEqual([]);
    }
    expect(harness.nodes(worker.latest.tree, 'bold')).toHaveLength(2);
    expect(harness.text(worker.latest.tree)).toContain('¥<script>not markup</script>');
    expect(harness.nodes(worker.latest.tree, 'script')).toHaveLength(0);
  });

  it('retains original GFM spans, code and escaped literal syntax without altering default compilation', () => {
    const text = markdown + '\n\n\\{root} and \\<svg>\n<card>real UI</card>\nTrailing **text**';
    const worker = harness.createWorkerHarness();
    const result = compileSource(text, { preserveMarkdown: true });
    worker.createRunner('spans', { compiledDil: result.code, constants: result.constants, appData: result.appData });
    const spans = harness.nodes(worker.latest.tree, 'markdown-fragment');
    expect(spans[0].p.source).toContain(markdown);
    expect(spans[0].p.source).toContain('\\{root} and \\<svg>');
    expect(spans[1].p.source).toContain('Trailing **text**');
    expect(harness.nodes(worker.latest.tree, 'card')).toHaveLength(1);
    expect(compileSource(text).code).not.toContain('markdown-fragment');
  });

  it('every streamed prefix defers unfinished declarations and tags even when Markdown is preserved', () => {
    const text = 'A table:\n' + markdown + '\n{@body const [n,setN] = DIL.useState(8)}\n<card>{n}</card>';
    const worker = harness.createWorkerHarness();
    for (let length = 0; length <= text.length; length++) {
      const result = compileSource(text.slice(0, length), { preserveMarkdown: true });
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!length) worker.createRunner('stream', payload); else worker.setCompiledDil(payload);
      for (const span of harness.nodes(worker.latest?.tree, 'markdown-fragment')) {
        expect(span.p.source).not.toContain('{@body'); expect(span.p.source).not.toContain('DIL.useState');
      }
      expect(worker.messages.filter((message: any) => message.kind === 'failure')).toEqual([]);
    }
  });

  it('updates prose independently while retaining an edited input and its event handlers', async () => {
    const cleanup = vi.fn();
    const renderer = vi.fn((node: HTMLElement, source: string) => {
      // The application owns sanitization; this fixture contains no raw HTML.
      node.innerHTML = marked.parse(source, { async: false }) as string;
      return cleanup;
    });
    const { view, root } = create(renderer);
    const body = '{@body const [name,setName] = DIL.useState("A")}\n<card key="edit"><input value={name} onChange={setName}/></card>\n';
    view.update({ messageId: 'm', text: body + markdown }); await flush();
    expect(root.querySelector('table')).not.toBeNull(); expect(root.querySelector('pre code')!.textContent).toContain('    print({"a": 8})');
    const input = root.querySelector('input') as HTMLInputElement;
    input.value = 'edited'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    const count = renderer.mock.calls.length;
    view.update({ messageId: 'm', text: body + markdown }); await flush(); expect(renderer).toHaveBeenCalledTimes(count);
    view.update({ messageId: 'm', text: body + markdown + '\n\nMore prose' }); await flush();
    expect(root.querySelector('input')).toBe(input); expect(input.value).toBe('edited'); expect(view.getState()).toMatchObject({ name: 'edited' });
    expect(cleanup).toHaveBeenCalledTimes(1); view.destroy(); expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it('computed prose still evaluates expressions rather than showing their source', async () => {
    const { view, root } = create((node, source) => { node.textContent = source; });
    view.update({ messageId: 'm', text: '{@body const n = 8}\nTotal: {n * 2} seats' }); await flush();
    expect(root.querySelector('.dil-root')!.textContent?.trim()).toBe('Total: 16 seats');
  });

  it('a failed trusted renderer falls back to safe text and reports the host error', async () => {
    const error = vi.fn(); const { view, root } = create(() => { throw new Error('host markdown failed'); }, { onError: error });
    view.update({ messageId: 'm', text: 'Readable answer' }); await flush();
    expect(root.querySelector('.dil-root')!.textContent).toContain('Readable answer');
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ code: 'markdown-render-error', messageId: 'm' }));
  });

  it('static rendering executes cleanup on updates and instance destruction', () => {
    const cleanup = vi.fn(), renderer = vi.fn((node: HTMLElement, source: string) => { node.textContent = source; return cleanup; });
    const { view } = create(renderer, { mode: 'fallback' });
    view.update({ messageId: 'm', text: 'one' }); view.update({ messageId: 'm', text: 'two' });
    expect(cleanup).toHaveBeenCalledTimes(1); view.destroy(); expect(cleanup).toHaveBeenCalledTimes(2);
  });
});
