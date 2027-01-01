import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileSource } from '../src/compiler';
vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { componentNames, mount } from '../src/index';
import type { Options } from '../src/policy';

const views: ReturnType<typeof mount>[] = [];
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
const create = (options: Options = {}) => {
  const container = document.createElement('div'); document.body.append(container);
  const view = mount(container, options); views.push(view);
  return { view, root: container.firstElementChild!.shadowRoot! };
};
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); vi.restoreAllMocks(); });
const feeTable = '<table><table-row><table-cell>Q_PD_FEE_FAIL<br/>**100元/月** · 销售品v2</table-cell><table-cell><badge color="danger">未通过</badge></table-cell></table-row></table>';

describe('bounded HTML compatibility in DIL messages', () => {
  it.each([[1,'2xl'],[2,'xl'],[3,'lg'],[4,'md'],[5,'sm'],[6,'xs']])('maps h%i to a %s DIL title', async (level,size) => {
    const {view,root} = create();
    view.update({messageId:'heading',text:`<H${level} text="数据" /><title size="${size}">数据</title>`});
    await flush();
    const [heading,title] = root.querySelectorAll('.dil-title');
    expect(heading.className).toBe(title.className);
    expect(heading.textContent).toBe(title.textContent);
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.getAttribute('aria-level')).toBe(String(level));
  });

  it.each(['section','article','header','footer','main','aside','nav','hgroup'])('uses column layout and shared state inside <%s>', async tag => {
    const {view,root}=create();
    const layout = 'gap={3} padding={2} align="center"';
    view.update({messageId:'layout',text:`<${tag} ${layout}>
      {@body const [n,setN]=DIL.useState(4)}<button onClick={()=>setN(n+1)}>增加</button>
    </${tag}><column ${layout}><text>数值{n}</text></column>`});
    await flush();
    const [alias,column]=root.querySelectorAll<HTMLElement>('.dil-column');
    expect(alias.className).toBe(column.className);
    expect(alias.style.cssText).toBe(column.style.cssText);
    expect(column.textContent).toBe('数值4');
    alias.querySelector('button')!.click(); await flush();
    expect(column.textContent).toBe('数值5');
  });

  it('keeps inline semantics, figure captions and definition lists inside a disclosure', async () => {
    const {view,root}=create();
    const inline='abbr bdi bdo cite data del dfn ins kbd mark q ruby rt rp s samp time u var'.split(' ');
    view.update({messageId:'semantics',text:`<details open><summary>读数</summary>
      <figure><blockquote>${inline.map(tag=>`<${tag}>读数</${tag}>`).join('')}</blockquote><figcaption>数据来源</figcaption></figure>
      <address>科研基地</address><dl><dt>发电<dd>90<dt>储能<dd>1200</dl>
    </details>`});
    await flush();
    for (const tag of inline) expect(root.querySelector(`blockquote ${tag}`)?.textContent).toBe('读数');
    expect(root.querySelector('figcaption.dil-caption')?.textContent).toBe('数据来源');
    expect(root.querySelector('address')?.textContent).toBe('科研基地');
    expect([...root.querySelectorAll('dl > dt, dl > dd')].map(x=>x.textContent)).toEqual(['发电','90','储能','1200']);
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('preserves a manual disclosure through streaming, rerenders and a later state change', async () => {
    const {view,root} = create();
    const prefix = `{@body const [n,setN] = DIL.useState(1)}
<DETAILS open><SUMMARY>运行日志</summary><text>记录{n}</text>`;
    view.update({messageId:'logs', text:prefix, streaming:true}); await flush();
    const details = root.querySelector('details')!, summary = root.querySelector('summary')!;
    expect(details.open).toBe(true);
    expect(details.classList.contains('dil-card')).toBe(true);
    summary.click();
    expect(details.open).toBe(false);
    const finished = prefix + '<details><summary>子项</summary><text>正常</text></details></details><button onClick={()=>setN(n+1)}>增加</button>';
    view.update({messageId:'logs', text:finished}); await flush();
    expect(root.querySelector('details')).toBe(details);
    expect(details.open).toBe(false);
    summary.click();
    const child = details.querySelector('details')!;
    child.querySelector('summary')!.click();
    root.querySelector('button')!.click(); await flush();
    expect(details.open).toBe(true);
    expect(child.open).toBe(true);
    expect(details.textContent).toContain('记录2');
    view.update({messageId:'logs', text:finished.replace('DETAILS open', 'DETAILS open={false}')}); await flush();
    expect(details.open).toBe(false);
    expect(child.open).toBe(true);
    view.update({messageId:'other', text:'<details><summary>新对话</summary>初始折叠</details>'}); await flush();
    expect(root.querySelector('details')).not.toBe(details);
    expect(root.querySelector('details')!.open).toBe(false);
  });

  it.each([false,true])('shares DIL headings and row/cell presentation in mixed tables (host Markdown %s)', async trusted => {
    const {view,root} = create(trusted ? {markdownRenderer:(node,text)=>{node.textContent=text;}} : {});
    const source = `<article><section>
      {@body const [n,setN]=DIL.useState(2)}
      <h2>用量</h2><title size="xl">原生标题</title>
      <table><thead><TR><th>地点</th><th>数量</th></TR></thead><tbody>
        {#each [1,2] as i}<tr><td>基地{i}</td><td>{n*i}</td></tr>{/each}
      </tbody><tfoot><tr><td>合计</td><td>{n*3}</td></tr></tfoot></table>
      <table><table-row header><table-cell>地点</table-cell><table-cell>数量</table-cell></table-row></table>
      <button onClick={()=>setN(5)}>更新</button>
    </section></article>`;
    view.update({messageId:'rows',text:source}); await flush();
    const titles=root.querySelectorAll('.dil-title'), rows=root.querySelectorAll('.dil-table-row');
    expect(titles).toHaveLength(2);
    expect(titles[0].className).toBe(titles[1].className);
    expect(rows).toHaveLength(5);
    expect(rows[0].className).toBe(rows[4].className);
    expect(rows[0].querySelector('[role="columnheader"]')!.className).toBe(rows[4].querySelector('[role="cell"]')!.className);
    expect(rows[2].textContent).toBe('基地24');
    root.querySelector('button')!.click(); await flush();
    expect(rows[3].textContent).toBe('合计15');
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('uses the existing DIL select and preserves numeric values, loop labels and selected defaults', async () => {
    const {view,root}=create();
    const source=`{@body const [level,setLevel]=DIL.useState(2)}
      <select value={level} onChange={setLevel}>{#each [1,2] as i}<option value={i}>级别{i}</option>{/each}</select>
      <select value={level} options={[{label:"级别1",value:1},{label:"级别2",value:2}]} onChange={setLevel}/>
      <select><option disabled>请选择</option><OPTION value="x" selected>城市 &amp; 乡村</option><option>其他</option></select>
      <text>结果{level + 1}</text>`;
    view.update({messageId:'select',text:source,streaming:true}); await flush();
    const [html,dil,plain]=root.querySelectorAll('select');
    expect(html.parentElement!.className).toBe(dil.parentElement!.className);
    expect(html.parentElement!.innerHTML).toBe(dil.parentElement!.innerHTML);
    expect(html.innerHTML).toBe(dil.innerHTML);
    expect(html.value).toBe('2');
    expect(plain.value).toBe('x');
    expect(plain.options[0].disabled).toBe(true);
    expect(plain.options[1].textContent).toBe('城市 & 乡村');
    plain.value='其他'; plain.dispatchEvent(new Event('change',{bubbles:true}));
    html.value='1'; html.dispatchEvent(new Event('change',{bubbles:true})); await flush();
    expect(view.getState()).toEqual({level:1});
    expect(root.textContent).toContain('结果2');
    expect(dil.value).toBe('1');
    view.update({messageId:'select',text:source+'<text>完成</text>'}); await flush();
    expect(root.querySelectorAll('select')[2]).toBe(plain);
    expect(plain.value).toBe('其他');
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('preserves native options precedence and supports void inputs and word breaks', async () => {
    const {view,root}=create();
    const source=`<section><input type="range" min={1} max={10} value={6}><wbr></wbr>
      <input type="checkbox" checked><select options={["已有"]}><option>忽略</option></select>
      <mark>标记</mark><blockquote>引用</blockquote><text>尾部</text></section>`;
    expect(compileSource(source).diagnostics).toEqual([]);
    view.update({messageId:'void',text:source}); await flush();
    expect(root.querySelector<HTMLInputElement>('.dil-slider input')?.value).toBe('6');
    expect(root.querySelector<HTMLInputElement>('.dil-checkbox input')?.checked).toBe(true);
    expect(root.querySelectorAll('wbr')).toHaveLength(1);
    expect(root.querySelector('select')?.textContent).toBe('已有');
    expect(root.textContent).not.toContain('忽略');
    expect(root.querySelector('mark')?.textContent).toBe('标记');
    expect(root.querySelector('blockquote')?.textContent).toBe('引用');
    expect(root.textContent).toContain('尾部');
  });

  it('allows conventional omitted end tags and projects readable labels and rows', async () => {
    const {view, root} = create();
    const source = `<details><summary>统计</summary><h3>用量</h3>
<table><thead><tr><th>地区<th>数量<tbody><tr><td>甲<td>3<tr><td>乙<td>6</table>
<ul><li>已完成<li>未完成</ul><select><option>甲<option>乙</select></details><text>后续</text>`;
    const compiled = compileSource(source);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.fallbackMarkdown).toContain('### 用量');
    expect(compiled.fallbackMarkdown).toContain('| 地区 | 数量 |');
    expect(compiled.fallbackMarkdown).toContain('| 甲 | 3 |');
    view.update({messageId:'omitted',text:source}); await flush();
    expect(root.querySelectorAll('.dil-table-row')).toHaveLength(3);
    expect(root.querySelectorAll('.dil-table-cell')).toHaveLength(6);
    expect(root.querySelectorAll('li')).toHaveLength(2);
    expect(root.querySelectorAll('option')).toHaveLength(2);
    expect(root.querySelector('details')?.nextElementSibling?.textContent).toBe('后续');
  });

  it('seeds an implicit DIL field from the selected literal option and supports disabled groups', async () => {
    const {view,root} = create();
    const source = `<select value={key} onChange={setKey}>
      <option value={1}>一</option><option selected value={2}>二</option>
      <optgroup label="备用" disabled><option value={3}>三</option></optgroup>
    </select><text>结果{key+1}</text>`;
    view.update({messageId:'logical',text:source}); await flush();
    expect(root.querySelector('select')?.value).toBe('2');
    expect(view.getState()).toEqual({key:2});
    expect(root.querySelectorAll('option')[2].disabled).toBe(true);
    expect(root.textContent).toContain('结果3');
  });

  it.each([
    ['grouped', '<optgroup label="组"><option value={1}>甲<option selected value={2}>乙</optgroup>', 2],
    ['hidden', '<option hidden value={1}>甲<option value={2}>乙', 2],
    ['disabled group', '<optgroup disabled><option value={1}>甲</optgroup><option value={2}>乙', 2],
    ['enabled', '<option disabled={false} value={0}>甲<option value={2}>乙', 0],
    ['selected literal', '<option value={1}>甲<option selected={true} value={2}>乙', 2],
    ['last selection', '<option selected value={1}>甲<option selected value={2}>乙', 2],
    ['label only', '<option label="甲"/><option label="乙"/>', '甲'],
    ['literal text', '<option>甲 &amp; 乙</option>', '甲 & 乙'],
  ])('matches implicit state to the unbound select for %s options', async (_,choices,expected) => {
    const {view,root}=create();
    const text=`<select value={key} onChange={setKey}>${choices}</select><select>${choices}</select>`;
    view.update({messageId:'default',text}); await flush();
    const [bound,unbound]=root.querySelectorAll('select');
    expect(view.getState()).toEqual({key:expected});
    expect(bound.value).toBe(String(expected));
    expect(bound.value).toBe(unbound.value);
  });

  it('waits for the selected option before initializing an implicit field while other controls stay live', async () => {
    const {view,root}=create();
    let text=`{@body const [n,setN]=DIL.useState(3)}
      <details open><summary>参数</summary><button onClick={()=>setN(n+1)}>增加</button><text>数量{n}</text>
      <select value={power} onChange={setPower}>`;
    view.update({messageId:'partial',text,streaming:true}); await flush();
    const button=root.querySelector('button')!;
    button.click(); await flush();
    expect(view.getState()).toEqual({n:4});
    text+='<optgroup label="功率"><option value={1}>一</option>';
    view.update({messageId:'partial',text,streaming:true}); await flush();
    expect(root.querySelector('select')).toBeNull();
    expect(root.querySelector('button')).toBe(button);
    expect(root.querySelector('details')?.textContent).toContain('数量4');
    text+='<option selected value={2}>二</option></optgroup></select><text>合计{power*n}</text>';
    view.update({messageId:'partial',text,streaming:true}); await flush();
    const field=root.querySelector('select')!;
    expect(field.value).toBe('2');
    expect(root.querySelector('details')?.textContent).toContain('合计8');
    field.value='1'; field.dispatchEvent(new Event('change',{bubbles:true})); await flush();
    view.update({messageId:'partial',text:text+'</details>'}); await flush();
    expect(root.querySelector('select')).toBe(field);
    expect(view.getState()).toEqual({n:4,power:1});
    expect(root.querySelector('details')?.textContent).toContain('合计4');
  });

  it('renders option groups once and updates only active choices without resetting a valid selection', async () => {
    const {view,root}=create();
    const source=`{@body const [more,setMore]=DIL.useState(true)}
      <select>
        <optgroup label="常用"><option value="a">甲<option value="b">乙</optgroup>
        {#if more}<option value="c">丙</option>{/if}
        <optgroup disabled label="预留"><option value="d">丁</option></optgroup>
        <option hidden value="e">隐藏项</option>
      </select><button onClick={()=>setMore(!more)}>切换</button>`;
    view.update({messageId:'choices',text:source}); await flush();
    const field=root.querySelector('select')!, wrap=field.parentElement!;
    expect([...field.options].map(o=>o.textContent)).toEqual(['常用 · 甲','常用 · 乙','丙','预留 · 丁']);
    expect(field.options[3].disabled).toBe(true);
    expect(wrap.textContent).toBe(field.textContent);
    expect(wrap.textContent).not.toContain('隐藏项');
    field.value='b'; field.dispatchEvent(new Event('change',{bubbles:true}));
    root.querySelector('button')!.click(); await flush();
    expect(field.options).toHaveLength(3);
    expect(field.value).toBe('b');
    expect(wrap.textContent).toBe(field.textContent);
    root.querySelector('button')!.click(); await flush();
    field.value='c'; field.dispatchEvent(new Event('change',{bubbles:true}));
    root.querySelector('button')!.click(); await flush();
    expect(field.value).toBe('a');
    expect(wrap.querySelector('[data-d-component="option"], [data-d-component="optgroup"]')).toBeNull();
  });

  it('retains invalid layout siblings, DIL input defaults and branch-local declarations', async () => {
    const {view,root}=create();
    view.update({messageId:'boundaries',text:`<section gap={missing.gap}>
      <details open padding={missing.padding}><summary>用量</summary>
        <input type=range min={10} max={20} value={qty} onChange={setQty}>
        {#each [1,2] as i}<article>{@body const row=qty*i}<text>明细{row}</text></article>{/each}
      </details><text>局部变量{typeof row}</text>
      <select><option value=north>北</option><option selected value=south>南</option></select>
    </section>`}); await flush();
    expect(root.querySelector('details')?.open).toBe(true);
    expect(root.querySelector('input')?.value).toBe('10');
    expect(view.getState()).toEqual({qty:10});
    expect(root.textContent).toContain('明细10明细20');
    expect(root.textContent).toContain('局部变量undefined');
    expect(root.querySelector('select')?.value).toBe('south');
  });

  it('keeps HTML examples, attributes and comments inert without suppressing safe descendants', async () => {
    const {view,root}=create();
    view.update({messageId:'inert',text:`<details onclick="bad()" open style="position:fixed" id="raw">
      <summary onmouseover="bad()">内容</summary>
      <!-- <button>隐藏</button>{@body const [bad,setBad]=DIL.useState(2)} -->
      <code><summary>仅源码</summary></code><strong>可见</strong>
      <script>bad()</script><iframe src="https://example.org">备用</iframe>
    </details>`}); await flush();
    expect(root.querySelectorAll('summary')).toHaveLength(1);
    expect(root.querySelector('code')?.textContent).toBe('<summary>仅源码</summary>');
    expect(root.querySelector('button,script,iframe,[onclick],[onmouseover],#raw')).toBeNull();
    expect(root.querySelector('details')!.style.position).toBe('');
    expect(root.querySelector('strong')?.textContent).toBe('可见');
    expect(view.getState()).toEqual({});
  });

  it('displays an uppercase IMG with attributes as an image and keeps its following text', async () => {
    const errors = vi.fn(), resolveAsset = vi.fn(async () => ({ url: 'https://example.org/KeepCase.JPG', mimeType: 'image/jpeg' }));
    const { view, root } = create({ onError: errors, resolveAsset });
    const source = '<CARD><IMG src="attachment://att_photo" alt="照片"><TEXT>图片下面的文字</text></card>';
    view.update({ messageId: 'image', text: source }); await flush();
    expect(root.querySelector('img')?.src).toBe('https://example.org/KeepCase.JPG');
    expect(root.querySelector('img')?.alt).toBe('照片');
    expect(root.querySelector('.dil-card > [data-d-component="text"]')?.textContent).toBe('图片下面的文字');
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
    const restored = create({ resolveAsset });
    restored.view.update({ messageId: 'image', text: source }); await flush();
    expect(restored.root.querySelector('img')?.src).toBe('https://example.org/KeepCase.JPG');
    expect(restored.root.querySelector('[data-d-component="text"]')?.textContent).toBe('图片下面的文字');
  });

  it.each([false, true])('renders the actual fee table and restores history (host Markdown: %s)', async trusted => {
    const errors = vi.fn();
    const options: Options = { onError: errors };
    if (trusted) options.markdownRenderer = (node, source) => { node.textContent = source; };
    const { view, root } = create(options);
    view.update({ messageId: 'fee', text: feeTable }); await flush();
    const cell = root.querySelector('[data-d-component="table-cell"]')!;
    expect(cell.querySelectorAll('br')).toHaveLength(1);
    expect(cell.querySelector('strong')?.textContent).toBe('100元/月');
    expect(cell.textContent).toBe('Q_PD_FEE_FAIL100元/月 · 销售品v2');
    expect(root.querySelector('[role="status"]')).toBeNull(); expect(errors).not.toHaveBeenCalled();
    const restored = create(options);
    restored.view.update({ messageId: 'fee', text: feeTable }); await flush();
    expect(restored.root.querySelector('.dil-root')?.innerHTML).toBe(root.querySelector('.dil-root')?.innerHTML);
  });

  it.each(['<br>', '<br/>', '<br />', '<br></br>'])('retains following text and siblings for %s', async br => {
    const { view, root } = create();
    view.update({ messageId: 'break', text: `<div><span>前${br}后</span><p>下一段</p></div><text>末尾</text>` }); await flush();
    expect(root.querySelector('[data-d-component="div"] > span')?.textContent).toBe('前后');
    expect(root.querySelector('span > br')).not.toBeNull(); expect(root.querySelector('p')?.textContent).toBe('下一段');
    expect(root.querySelector('.dil-root')?.textContent).toBe('前后下一段末尾');
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('keeps input state and instance across streamed aliases and the final update', async () => {
    const source = '{@body const [n,setN] = DIL.useState(1)}<input value={n} type="number" onChange={setN}/><div><span>{n}<br></br>后</span><hr><p>尾</p></div>';
    const { view, root } = create(); const start = source.indexOf('<div>');
    view.update({ messageId: 'stream', text: source.slice(0, start), streaming: true }); await flush();
    const input = root.querySelector('input')!;
    input.value = '7'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    for (let i = start; i <= source.length; i++) {
      view.update({ messageId: 'stream', text: source.slice(0, i), streaming: true }); await flush();
      expect(root.querySelector('input')).toBe(input);
    }
    view.update({ messageId: 'stream', text: source, streaming: false }); await flush();
    expect(view.getState()).toMatchObject({ n: 7 });
    expect(root.querySelector('[data-d-component="span"]')?.textContent).toBe('7后');
    expect(root.querySelectorAll('br')).toHaveLength(1); expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it.each(['<img alt="图片">', '<img alt="图片"/>', '<img alt="图片"></img>', '<hr>', '<hr/>', '<hr></hr>'])('treats %s as an empty element without consuming its sibling', async tag => {
    const { view, root } = create();
    view.update({ messageId: 'empty', text: `<div>${tag}<span>后续内容</span></div>` }); await flush();
    const parent = root.querySelector('[data-d-component="div"]')!;
    expect(parent.children).toHaveLength(2);
    expect(parent.lastElementChild?.textContent).toBe('后续内容');
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('supports text formatting, paragraphs and nested lists', async () => {
    const { view, root } = create(); const tags = ['b', 'strong', 'i', 'em', 'small', 'sub', 'sup'];
    view.update({ messageId: 'text', text: '<div><p>第一段</p><p>' + tags.map(t => `<${t}>${t}</${t}>`).join('') + '</p><ol><li>第一项<ul><li>子项</li></ul></li><li>第二项</li></ol></div>' }); await flush();
    for (const tag of tags) { expect(root.querySelector(tag)?.textContent).toBe(tag); expect(componentNames).toContain(tag); }
    expect(root.querySelectorAll('p')).toHaveLength(2);
    expect(root.querySelector('ol > li > ul > li')?.textContent).toBe('子项');
    expect(root.querySelector('ol')?.classList.contains('dil-list-number')).toBe(true);
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('reuses image resources and link URL handling without forwarding HTML attributes', async () => {
    const resolveAsset = vi.fn(async () => ({ url: 'https://example.org/verified.png', mimeType: 'image/png' }));
    const { view, root } = create({ resolveAsset });
    view.update({ messageId: 'assets', text: '<img src="attachment://att_photo" alt="示意图" onerror="alert(1)" style="position:fixed"/><a href="https://example.org" onclick="alert(1)">来源</a><a href="javascript:alert(1)">无效链接</a><hr/>' }); await flush();
    expect(resolveAsset).toHaveBeenCalledTimes(1);
    const image = root.querySelector('img')!;
    expect(image.src).toBe('https://example.org/verified.png'); expect(image.alt).toBe('示意图');
    expect(image.hasAttribute('onerror')).toBe(false); expect(image.style.position).toBe('');
    const links = root.querySelectorAll('a');
    expect(links[0].getAttribute('href')).toBe('https://example.org');
    expect(links[0].hasAttribute('onclick')).toBe(false); expect(links[1].hasAttribute('href')).toBe(false);
    expect(root.querySelector('.dil-divider')).not.toBeNull(); expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('silently skips empty style tags between components and reports styles with CSS', async () => {
    const errors = vi.fn();
    const { view, root } = create({ onError: errors });
    const showStyle = async (content: string) => {
      view.update({ messageId: 'style', text: `<text>前</text><style>${content}</style><text>后</text>` });
      await flush();
    };
    for (const content of ['', '   ', '\n\t']) {
      await showStyle(content);
      expect(root.querySelector('.dil-root')?.textContent).toBe('前后');
      expect(root.querySelector('[data-d-component="style"]')).toBeNull();
    }
    expect(errors).not.toHaveBeenCalled();

    await showStyle('.result { color: red; }');
    expect(root.querySelector('[data-d-component="style"] [role="status"]')?.textContent).toBe('不支持的标签：<style>');
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ code: 'unsupported-tag' }));
  });

  it('honors trusted overrides and distinguishes unknown tags from host components', async () => {
    const errors = vi.fn(); const { view, root } = create({ onError: errors, renderers: {
      'my-widget': () => ({ node: document.createElement('section'), update() {} }),
    } });
    view.update({ messageId: 'unknown', text: '<my-widget>已注册</my-widget><missing-tag>保留<strong>正文</strong></missing-tag><MissingHost>备用文字</MissingHost>' }); await flush();
    expect(root.querySelector('section')?.textContent).toBe('已注册');
    expect(root.querySelector('[data-d-component="missing-tag"] [role="status"]')?.textContent).toBe('不支持的标签：<missing-tag>');
    expect(root.querySelector('[data-d-component="missing-tag"] strong')?.textContent).toBe('正文');
    expect(root.querySelector('[data-d-component="MissingHost"]')?.textContent).toContain('宿主组件未注册');
    expect(root.querySelector('[data-d-component="MissingHost"]')?.textContent).toContain('备用文字');
    expect(errors.mock.calls.map(([error]) => error.code)).toEqual(['unsupported-tag', 'host-component-unavailable']);
    view.update({ messageId: 'unknown', text: '<my-widget>已注册</my-widget><missing-tag>更新正文</missing-tag>' }); await flush();
    expect(root.querySelector('[data-d-component="missing-tag"]')?.textContent).toBe('不支持的标签：<missing-tag>更新正文');
  });

  it('keeps code examples literal and unsupported HTML inert', async () => {
    const { view, root } = create();
    view.update({ messageId: 'literal', text: '`<br/>`\n\n```html\n<div><img src="x"><br></div>\n```\n\n<iframe src="https://example.org">备用内容</iframe><script>notExecutable()</script>' }); await flush();
    expect(root.querySelector('pre')?.textContent).toBe('<div><img src="x"><br></div>');
    expect(root.querySelector('code')?.textContent).toBe('<br/>');
    expect(root.querySelector('br, img, iframe, script')).toBeNull();
    expect(root.querySelector('[data-d-component="iframe"]')?.textContent).toContain('备用内容');
  });

  it('preserves breaks, paragraph boundaries and lists in static fallback', async () => {
    const source = '<div><p>第一行<br>第二行</p><p>第二段 <span>行内 </span><strong>文字</strong></p><ol><li>甲</li><li>乙</li></ol><img alt="示意图"/></div>';
    const compiled = compileSource(source);
    expect(compiled.fallbackMarkdown).toContain('第一行  \n第二行');
    expect(compiled.fallbackMarkdown).toContain('第二段 行内 文字');
    expect(compiled.fallbackMarkdown).toContain('1. 甲\n2. 乙');
    expect(compileSource(feeTable).fallbackMarkdown).toContain('Q_PD_FEE_FAIL / **100元/月**');
    const { view, root } = create({ mode: 'fallback' });
    view.update({ messageId: 'static', text: source }); await flush();
    expect(root.querySelector('br')).not.toBeNull(); expect(root.querySelector('ol')?.textContent).toBe('甲乙');
    expect(root.textContent).toContain('示意图');
  });
});
