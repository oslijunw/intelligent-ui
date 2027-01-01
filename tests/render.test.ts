import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import harness from './worker-harness.cjs';
import { calculator, arithmetic, mortgage, wireframe, dashboard, form, fiveCards, plain } from './fixtures';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';
import type { Options } from '../src/policy';
import { renderMarkdown } from '../src/markdown';

let container: HTMLDivElement, views: ReturnType<typeof mount>[];
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
const create = (options: Options = {}) => { const view = mount(container, options); views.push(view); return view; };
const shadow = (index = 0) => container.children[index].shadowRoot!;
async function update(view: ReturnType<typeof mount>, text = calculator, messageId = 'm1', streaming = false) { view.update({ messageId, text, streaming }); await flush(); }
async function input(node: Element, value: string, type = 'input') { (node as HTMLInputElement).value = value; node.dispatchEvent(new Event(type, { bubbles: true })); await flush(); }

beforeEach(() => { container = document.createElement('div'); document.body.append(container); views = []; harness.instances.length = 0; });
afterEach(() => { views.forEach(view => view.destroy()); container.remove(); vi.restoreAllMocks(); });

describe('simple and complex interactive scenes', () => {
  it('keeps sibling DOM on factory, update and cleanup failures and retries a repaired component', async () => {
    const diagnostics: any[] = [];
    const view = create({ onDiagnostic: d => { diagnostics.push(d); }, renderers: {
      Broken: (props) => {
        if (props.mode === 'create') throw Error('private factory detail');
        const node = document.createElement('strong');
        return {node,update(next) {
          if (next.mode === 'update') throw Error('private update detail');
          node.textContent = '成功';
        }, destroy() { throw Error('private cleanup detail'); }};
      },
    }});
    const source = (mode: string) => `{@body const [n,setN]=DIL.useState(1)}
<column><input value={n}/><Broken mode="${mode}"/><button onClick={()=>setN(n+1)}>后文{n}</button></column>`;
    await update(view, source('create'));
    const field = shadow().querySelector('input')!, button = shadow().querySelector('button')!;
    expect(button).toBeTruthy();
    expect(shadow().querySelectorAll('[data-dil-unavailable]')).toHaveLength(1);
    field.focus();
    await update(view,source('ok'));
    expect(shadow().querySelector('strong')?.textContent).toBe('成功');
    await update(view,source('update'));
    expect(shadow().activeElement).toBe(field);
    expect(shadow().querySelector('button')).toBe(button);
    button.click(); await flush();
    expect(button.textContent).toBe('后文2');
    expect(diagnostics.filter(d => d.code === 'component_failed').map(d => d.stage))
      .toEqual(expect.arrayContaining(['create','update','destroy']));
    expect(JSON.stringify(diagnostics)).not.toMatch(/private|Broken/);
    await update(view,source('ok'));
    expect(shadow().querySelectorAll('[data-dil-unavailable]')).toHaveLength(0);
    expect(shadow().querySelectorAll('strong')).toHaveLength(1);
    expect(shadow().querySelector('input')).toBe(field);
  });

  it('filters malformed chart rows and series, keeping a local placeholder for unusable charts', async () => {
    const view = create();
    await update(view, `<column><title>标题</title>
<chart xAxis={{dataKey:"hour"}} series={[null,{dataKey:"load",type:"line"}]} data={[{hour:0,load:5},null,{hour:2,load:9}]}/>
<pie-chart data={[null,{label:"一",value:2}]}/><chart data={[null]}/><button>后文</button></column>`);
    expect(shadow().querySelectorAll('.dil-chart-dot')).toHaveLength(2);
    expect(shadow().querySelectorAll('.dil-chart-slice')).toHaveLength(1);
    expect(shadow().querySelector('[data-dil-unavailable]')?.textContent).toBe('图表暂时不可用');
    expect(shadow().querySelector('button')?.textContent).toBe('后文');
    await update(view, '<Chart content={{chartType:"bar",data:[null,{name:"A",value:3}]}}/><Chart content={{chartType:"line",data:[null]}}/>');
    expect(shadow().querySelectorAll('.dil-chart-bar')).toHaveLength(1);
    expect(shadow().querySelectorAll('[data-dil-unavailable]')).toHaveLength(1);
    await update(view,'<chart data={[{name:"B",value:5}]}/><text>正常</text>');
    expect(shadow().querySelector('[data-dil-unavailable]')).toBeNull();
    expect(shadow().querySelectorAll('.dil-chart-bar')).toHaveLength(1);
  });

  it('preserves live controls while casing changes and applies folded policies and overrides', async () => {
    const onAction = vi.fn(), onError = vi.fn();
    const view = create({ onAction, onError, componentPolicy: { SLIDER: 'hide' }, renderers: {
      Card: () => ({ node: document.createElement('article'), update() {} }),
    } });
    const source = '{@body const [count,setCount] = DIL.useState(1)}<CARD><INPUT type="number" value={count} onChange={setCount}/><SLIDER value={count}/><BUTTON onClick={()=>GenUI.issueNewTurn("继续")}>继续</button></card>';
    await update(view, source);
    const field = shadow().querySelector('input')!;
    await input(field, '7');
    await update(view, source.replace('<CARD>', '<card>').replace('<INPUT ', '<input ').replace('<BUTTON ', '<Button '));
    expect(shadow().querySelector('input')).toBe(field);
    expect(view.getState()).toMatchObject({ count: 7 });
    expect(shadow().querySelector('article')).not.toBeNull();
    expect(shadow().querySelector('input[type="range"]')).toBeNull();
    shadow().querySelector('button')!.click(); await flush();
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ state: expect.objectContaining({ count: 7 }) }));
    expect(onError).not.toHaveBeenCalled();
  });

  it('matches custom renderers case-insensitively, including after a registry update', async () => {
    const make = (tag: string) => () => ({ node: document.createElement(tag), update() {} });
    const view = create({ renderers: { OrderView: make('article') } });
    await update(view, '<ORDERVIEW><TEXT>订单</text></orderview>');
    expect(shadow().querySelector('article')?.textContent).toBe('订单');
    view.configure({ renderers: { orderview: make('aside') } }); await flush();
    expect(shadow().querySelector('aside')?.textContent).toBe('订单');
    view.configure({ componentPolicy: { ORDERview: 'hide' } }); await flush();
    expect(shadow().querySelector('aside')).toBeNull();
  });

  it('shows input/textarea labels and keeps editing and focus events working', async () => {
    const view = create();
    await update(view, '{@body const [date,setDate] = DIL.useState("2026-11-10")}\n{@body const [note,setNote] = DIL.useState("")}\n<input type="date" label="开始日期" value={date} onChange={setDate}/><textarea label="备注" value={note} onChange={setNote}/>');
    const fields = shadow().querySelectorAll('.iui-field-label');
    expect([...fields].map(node => node.textContent)).toEqual(['开始日期', '备注']);
    const date = shadow().querySelector('input')!;
    expect(date.labels?.[0]?.textContent).toBe('开始日期');
    await input(date, '2026-11-12'); await input(shadow().querySelector('textarea')!, '休息');
    expect(view.getState()).toMatchObject({ date: '2026-11-12', note: '休息' });
  });

  it('uses numeric X distances, keeps explicit categories, and leaves gaps for missing Y', async () => {
    const view = create();
    const chart = (xType?: string) => `<Chart content={{chartType:"line",xKey:"x",xType:${JSON.stringify(xType || 'number')},series:[{dataKey:"y"}],data:[{x:0,y:0},{x:25,y:25},{x:100,y:100}]}}/>`;
    await update(view, chart());
    const positions = () => [...shadow().querySelectorAll('.dil-chart-dot')].map(node => Number(node.getAttribute('cx')));
    let x = positions(); expect((x[1] - x[0]) / (x[2] - x[0])).toBeCloseTo(.25, 2);
    await update(view, chart('category'));
    x = positions(); expect((x[1] - x[0]) / (x[2] - x[0])).toBeCloseTo(.5, 2);
    await update(view, '<Chart content={{chartType:"line",xKey:"x",series:[{dataKey:"y"}],data:[{x:0,y:2},{x:20,y:null},{x:100,y:8}]}}/>');
    expect(shadow().querySelectorAll('.dil-chart-dot')).toHaveLength(2);
    expect(shadow().querySelector('.dil-chart-line')?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
  });
  it('mixes media and responsive compositions with local state without resetting playback on stream updates', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    const source = `{@body const [n,setN] = DIL.useState(2)}
<column><row stack="sm"><column width={180} shrink={false}><image src="attachment://att_photo" aspectRatio="3/4"/></column>
<column flex><title>Example</title><input type="number" value={n} onChange={setN}/><text>{n*2}</text></column></row>
<grid columns={[3,2]} rowHeight={100} gap={1}><grid-item rowSpan={2}><image src="attachment://att_photo"/></grid-item>
<grid-item><video key="movie" src="attachment://att_movie" aspectRatio="16/9"/></grid-item><grid-item><text>Details</text></grid-item></grid>
<audio key="sound" src="attachment://att_sound"/></column>`;
    const view = create(); await update(view, source, 'mixed', true); await flush();
    const audio = shadow().querySelector('audio')!, video = shadow().querySelector('video')!;
    audio.currentTime = 8; video.currentTime = 12;
    expect(shadow().querySelector('.iui-stack-sm')).not.toBeNull();
    expect((shadow().querySelector('.dil-grid') as HTMLElement).style.gridTemplateColumns).toBe('minmax(0, 3fr) minmax(0, 2fr)');
    expect((shadow().querySelector('.dil-grid-item') as HTMLElement).style.gridRow).toBe('span 2');
    await input(shadow().querySelector('input')!, '7');
    await update(view, source + '\nTrailing content', 'mixed'); await flush();
    expect(shadow().querySelector('audio')).toBe(audio); expect(audio.currentTime).toBe(8);
    expect(shadow().querySelector('video')).toBe(video); expect(video.currentTime).toBe(12);
    expect(view.getState()).toMatchObject({ n: 7 });
    expect(shadow().querySelectorAll('img')).toHaveLength(2);
    expect(shadow().querySelector('img')!.getAttribute('src')).toContain('/files/att_photo');
  });

  it('starts no sandbox or UI placeholder for empty output, but defers unfinished UI', async () => {
    const view = create();
    expect(harness.instances.length).toBe(0);
    await update(view, '', 'm1', true);
    expect(shadow().querySelector('[role=status]')).toBeNull();
    expect(harness.instances.length).toBe(0);
    await update(view, '{@body const [seats,setSeats] = DIL.useState(', 'm1', true);
    expect(shadow().querySelector('[data-iui-loading]')).not.toBeNull();
    expect(shadow().querySelector('.dil-root')!.textContent).not.toContain('useState');
  });

  it('updates calculations and charts locally, sends named state only on explicit user action', async () => {
    const action = vi.fn(), fetch = vi.spyOn(globalThis, 'fetch');
    const view = create({ onAction: action }); await update(view);
    const slider = shadow().querySelector('input[type=range]')!;
    await input(slider, '12');
    expect(shadow().textContent).toContain('348.00');
    expect(shadow().querySelector('.dil-chart-svg title')!.textContent).toContain('348');
    expect(action).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
    expect(view.getState()).toMatchObject({ seats: 12 });
    shadow().querySelector('button')!.click(); await flush();
    expect(action).toHaveBeenCalledTimes(1);
    expect(action.mock.calls[0][0]).toMatchObject({ type: 'continue_conversation', messageId: 'm1', state: { seats: 12 } });
    view.destroy(); expect(action.mock.calls[0][0].signal.aborted).toBe(true);
  });

  it('a four-operation calculator handles divide-by-zero, negatives, decimals and reset', async () => {
    const view = create(); await update(view, arithmetic);
    const fields = shadow().querySelectorAll('input');
    expect(shadow().textContent).toContain('结果：15');
    await input(shadow().querySelector('select')!, '/', 'change');
    expect(shadow().textContent).toContain('结果：4');
    await input(fields[1], '0'); expect(shadow().textContent).toContain('不能除以零');
    await input(fields[0], '-1.5'); await input(fields[1], '2');
    expect(shadow().textContent).toContain('结果：-0.75');
    shadow().querySelector('button')!.click(); await flush();
    expect(view.getState()).toMatchObject({ a: 0, b: 0, op: '+' });
  });

  it('mortgage calculations cover zero interest and changing amount/term', async () => {
    const view = create(); await update(view, mortgage);
    expect(shadow().textContent).toContain('月供：4490.45');
    const sliders = shadow().querySelectorAll('input[type=range]');
    await input(sliders[2], '0'); expect(shadow().textContent).toContain('月供：2777.78');
    await input(sliders[0], '300'); await input(sliders[1], '20');
    expect(shadow().textContent).toContain('月供：12500.00');
  });

  it('SVG wireframes draw real SVG shapes and react to a layout slider', async () => {
    const view = create(); await update(view, wireframe);
    const svg = shadow().querySelector('svg[aria-label="页面线稿"]')!;
    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
    for (const tag of ['rect', 'line', 'path', 'text', 'circle', 'ellipse', 'polygon', 'polyline']) expect(svg.querySelector(tag)).not.toBeNull();
    const line = svg.querySelector('line')!;
    expect(line.getAttribute('x1')).toBe('80');
    await input(shadow().querySelector('input')!, '120');
    expect(svg.querySelector('line')).toBe(line);
    expect(line.getAttribute('x1')).toBe('120');
  });

  it('renders multiline SVG labels as reactive tspans with filtered attributes', async () => {
    const onError = vi.fn(), view = create({ onError });
    await update(view, '{@body const [gap,setGap] = DIL.useState(29)}<button onClick={()=>setGap(36)}>Spacing</button><svg viewBox="0 0 220 360"><svg-text x={49} y={273} font-size={16}><tspan x={49} dy={0}>现有数据整合</tspan><tspan key="second" x={49} dy={gap} fill="url(https://outside.test/a.svg)" href="https://outside.test/">授权资源接入</tspan></svg-text></svg>');
    const lines = shadow().querySelectorAll('svg text tspan');
    expect(lines).toHaveLength(2);
    expect([...lines].map(line => line.textContent)).toEqual(['现有数据整合', '授权资源接入']);
    expect(lines[0].namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(lines[0].getAttribute('x')).toBe('49');
    expect(lines[1].getAttribute('dy')).toBe('29');
    expect(lines[1].hasAttribute('href')).toBe(false);
    expect(lines[1].hasAttribute('fill')).toBe(false);
    shadow().querySelector('button')!.click(); await flush();
    expect(shadow().querySelectorAll('tspan')[1]).toBe(lines[1]);
    expect(lines[1].getAttribute('dy')).toBe('36');
    expect(onError).not.toHaveBeenCalled();
  });

  it.each([40, 44])('gives a %spx avatar the same viewport width beside a flexible text column', async size => {
    const view = create();
    await update(view, `<row gap={3} align="start"><svg viewBox="0 0 40 40" width={${size}} height={${size}}><circle cx="20" cy="20" r="20"/><text x="20" y="26">主</text></svg><column flex={1}><caption>主智能体 · 10:24</caption><text>请检查规则执行情况</text></column></row>`);
    const svg = shadow().querySelector('svg')!, viewport = svg.parentElement!;
    expect(viewport.classList.contains('iui-diagram')).toBe(true);
    expect(viewport.style.width).toBe(`${size}px`);
    expect(viewport.style.flexShrink).toBe('0');
    expect(svg.style.width).toBe('100%');
    expect(viewport.nextElementSibling!.classList.contains('dil-column')).toBe(true);
    expect(viewport.nextElementSibling!.textContent).toContain('请检查规则执行情况');
  });

  it('updates absolute, percentage and automatic SVG widths without replacing live nodes or state', async () => {
    const view = create();
    const source = (width: number | string | null) => `{@body const [n,setN]=DIL.useState(1)}<input type="number" value={n} onChange={setN}/><row wrap><svg viewBox="0 0 40 40" width={${JSON.stringify(width)}} height={40}><text x="2" y="20">{n}</text></svg><text>正文</text></row>`;
    await update(view, source(40));
    const svg = shadow().querySelector('svg')!, viewport = svg.parentElement!, field = shadow().querySelector('input')!;
    await input(field, '7');
    for (const [width, expected, shrink] of [['44px', '44px', '0'], ['50%', '50%', '0'], [null, '100%', '']] as const) {
      await update(view, source(width));
      expect(shadow().querySelector('svg')).toBe(svg); expect(svg.parentElement).toBe(viewport);
      expect(viewport.style.width).toBe(expected); expect(viewport.style.flexShrink).toBe(shrink);
      expect(svg.style.width).toBe('100%'); expect(svg.textContent).toBe('7');
      expect(shadow().querySelector('input')).toBe(field); expect(view.getState()).toMatchObject({ n: 7 });
    }
  });

  it('keeps a large SVG minimum width inside an adaptive scrolling viewport', async () => {
    const view = create(); await update(view, '<svg viewBox="0 0 900 320" minWidth={720}><rect width={900} height={320}/></svg>');
    const svg = shadow().querySelector('svg')!, viewport = svg.parentElement!;
    expect(viewport.style.width).toBe('100%'); expect(viewport.style.minWidth).toBe('');
    expect(svg.style.width).toBe('100%'); expect(svg.style.minWidth).toBe('720px');
    expect(svg.style.maxWidth).toBe('none'); expect(viewport.style.flexShrink).toBe('');
  });

  it('renders message and JSON file icons instead of the unknown-icon dot', async () => {
    const view = create(); await update(view, '<row><icon name="messages-square"/><icon name="message-circle"/><icon name="file-json"/><icon name="unknown-example"/></row>');
    const icons = shadow().querySelectorAll('.dil-icon svg');
    expect(icons).toHaveLength(4);
    for (const icon of [...icons].slice(0, 3)) {
      expect(icon.querySelector('path')).not.toBeNull();
      expect(icon.querySelector('circle[r="3"]')).toBeNull();
    }
    expect(icons[3].querySelector('circle[r="3"]')).not.toBeNull();
  });

  it.each([false, true])('renders standard SVG text in groups, conditions and loops while preserving outer DIL text (Markdown=%s)', async markdown => {
    const onError = vi.fn(), view = create({ onError, markdownRenderer: markdown ? renderMarkdown : undefined });
    const source = `{@body const [offset,setOffset]=DIL.useState(12)}
<text>图外 **普通文本**</text><button onClick={()=>setOffset(24)}>移动</button>
<SVG viewBox="0 0 240 180">
  <rect x="0" y="0" width="200" height="160" fill="#eef7ee"/>
  <TEXT x={offset} y="20" font-size="12" text-anchor="middle" fill="#204a26">新家地址</TEXT>
  <g>
    {#if offset>0}<text x={offset} y="40"><tspan dy="0">归属核对 {offset}</tspan></text>{/if}
    {#each ["地址覆盖","多路宽带"] as label,index}<text key={label} x="12" y={60+index*20}>{label}</text>{/each}
  </g>
  <svg-text x="12" y="110">已有别名</svg-text>
  <text x="12" y="140">
    **字面文字**
  </text>
</svg>
<text>图后 **普通文本**</text>`;
    await update(view, source);
    const svg = shadow().querySelector('svg')!;
    const labels = svg.querySelectorAll('text');
    expect(labels).toHaveLength(6);
    expect([...labels].map(node => node.textContent!.trim())).toEqual(['新家地址', '归属核对 12', '地址覆盖', '多路宽带', '已有别名', '**字面文字**']);
    expect([...svg.querySelectorAll('*')].every(node => node.namespaceURI === 'http://www.w3.org/2000/svg')).toBe(true);
    expect(svg.querySelector('span,div,.iui-markdown,strong')).toBeNull();
    expect(labels[0].getAttribute('x')).toBe('12');
    expect(labels[0].getAttribute('font-size')).toBe('12');
    expect(labels[0].getAttribute('text-anchor')).toBe('middle');
    expect(labels[0].getAttribute('fill')).toBe('#204a26');
    expect([...shadow().querySelectorAll('.dil-text strong')].map(node => node.textContent)).toEqual(['普通文本', '普通文本']);
    shadow().querySelector('button')!.click(); await flush();
    expect(svg.querySelector('text')).toBe(labels[0]);
    expect(labels[0].getAttribute('x')).toBe('24');
    expect(labels[1].textContent).toBe('归属核对 24');
    expect(onError).not.toHaveBeenCalled();
  });

  it('filters, sorts and summarizes a table and chart with empty-state handling', async () => {
    const view = create(); await update(view, dashboard);
    expect(shadow().textContent).toContain('合计：250');
    expect(shadow().querySelectorAll('[role=row]').length).toBe(4);
    const checkbox = shadow().querySelector('input[type=checkbox]') as HTMLInputElement;
    checkbox.checked = true; checkbox.dispatchEvent(new Event('change', { bubbles: true })); await flush();
    expect(shadow().textContent).toContain('合计：80');
    expect(shadow().querySelectorAll('[role=row]').length).toBe(2);
    await input(shadow().querySelector('input[type=text]')!, 'no-match');
    expect(shadow().textContent).toContain('无匹配项');
    expect(shadow().querySelectorAll('[role=row]').length).toBe(1);
  });

  it('conditional forms submit through host actions without navigation', async () => {
    const action = vi.fn(), view = create({ onAction: action }); await update(view, form);
    const radios = shadow().querySelectorAll('input[type=radio]');
    expect(shadow().querySelector('textarea')).toBeNull();
    (radios[1] as HTMLInputElement).checked = true;
    radios[1].dispatchEvent(new Event('change', { bubbles: true })); await flush();
    expect(shadow().querySelector('textarea')).not.toBeNull();
    await input(shadow().querySelector('input[type=text]')!, 'Alice');
    await input(shadow().querySelector('textarea')!, 'Example Co');
    const submit = new Event('submit', { bubbles: true, cancelable: true });
    shadow().querySelector('form')!.dispatchEvent(submit); await flush();
    expect(submit.defaultPrevented).toBe(true);
    expect(action.mock.calls[0][0]).toMatchObject({ params: { text: '提交：Alice；备注：Example Co' }, state: { kind: 'company', name: 'Alice', note: 'Example Co' } });
  });
});

describe('streaming, policy, identity and cleanup', () => {
  it('ordinary prose streams normally, including literal dollar and root assignment text', async () => {
    const view = create();
    const text = '正常流式回答。$seats = 8，root = 示例，这些都是普通说明文字。';
    for (let cursor = 1; cursor <= text.length; cursor++) {
      await update(view, text.slice(0, cursor), 'prose', true);
      expect(shadow().querySelector('.dil-root')!.textContent).toBe(text.slice(0, cursor).trimEnd());
      expect(shadow().querySelector('[data-iui-loading]')).toBeNull();
    }
    await update(view, text, 'prose', false);
    expect(shadow().querySelector('.dil-root')!.getAttribute('aria-busy')).toBe('false');
    expect(harness.instances.length).toBe(1);
  });

  it('keeps SVG fill and stroke opacity when selecting and deselecting timeline rows', async () => {
    const view = create();
    await update(view, '{@body const [selected,setSelected] = DIL.useState(false)}<button onClick={()=>setSelected(!selected)}>Select</button><svg viewBox="0 0 100 100"><rect width={90} height={30} fill="currentColor" fill-opacity={selected?1:0.025} strokeOpacity={selected?0.5:0}/></svg>');
    const rect = shadow().querySelector('rect')!;
    expect(rect.getAttribute('fill-opacity')).toBe('0.025');
    expect(rect.getAttribute('stroke-opacity')).toBe('0');
    (shadow().querySelector('button') as HTMLButtonElement).click(); await flush();
    expect(rect.getAttribute('fill-opacity')).toBe('1');
    expect(rect.getAttribute('stroke-opacity')).toBe('0.5');
    (shadow().querySelector('button') as HTMLButtonElement).click(); await flush();
    expect(rect.getAttribute('fill-opacity')).toBe('0.025');
  });

  it('SVG attributes reject external resource references regardless of case or CSS escaping', async () => {
    const view = create();
    await update(view, '<svg viewBox="0 0 100 100"><rect fill="URL(https://example.org/a.svg#x)" stroke="u\\rl(https://example.org/x)" width={10} height={10}/></svg>');
    const rect = shadow().querySelector('rect')!;
    expect(rect.hasAttribute('fill')).toBe(false); expect(rect.hasAttribute('stroke')).toBe(false);
    expect(rect.getAttribute('width')).toBe('10');
  });

  it('reveals five cards progressively without replacing an already edited input', async () => {
    const view = create();
    const firstEnd = fiveCards.indexOf('</card>') + '</card>'.length;
    await update(view, fiveCards.slice(0, firstEnd), 'm1', true);
    expect(shadow().querySelectorAll('[data-d-component=card]').length).toBe(1);
    const field = shadow().querySelector('input')!; await input(field, 'Alice');
    for (let cursor = firstEnd + 1; cursor <= fiveCards.length; cursor += 17) await update(view, fiveCards.slice(0, cursor), 'm1', true);
    await update(view, fiveCards);
    expect(shadow().querySelectorAll('[data-d-component=card]').length).toBe(5);
    expect(shadow().querySelector('input')).toBe(field);
    expect((field as HTMLInputElement).value).toBe('Alice');
    expect(shadow().textContent).toContain('你好，Alice');
  });

  it('complete strategy buffers all partial content then renders the final document', async () => {
    const view = create({ renderStrategy: 'complete' });
    await update(view, fiveCards.slice(0, fiveCards.indexOf('</card>') + 7), 'm1', true);
    expect(shadow().querySelector('[data-iui-loading] svg')).not.toBeNull();
    expect(shadow().querySelector('input')).toBeNull(); expect(harness.instances.length).toBe(0);
    await update(view, fiveCards); expect(shadow().querySelectorAll('[data-d-component=card]').length).toBe(5);
  });

  it('preserves state through streaming revisions and isolates messages and mounts', async () => {
    const first = create(), second = create(); await update(first); await update(second);
    await input(shadow(0).querySelector('input')!, '20');
    await update(first, calculator + '\n<text>more</text>', 'm1', true);
    expect(shadow(0).textContent).toContain('580.00'); expect(shadow(1).textContent).toContain('232.00');
    await update(first, calculator, 'm2'); expect(shadow(0).textContent).toContain('232.00');
  });

  it('fallback/hidden policy creates no computation sandbox and never shows directives', async () => {
    const view = create({ mode: 'fallback' }); await update(view);
    expect(shadow().textContent).toContain('费用试算'); expect(shadow().querySelector('input')).toBeNull();
    expect(shadow().querySelector('.dil-root')!.textContent).not.toContain('DIL.useState');
    expect(harness.instances.length).toBe(0);
    view.configure({ mode: 'rich' }); await flush(); expect(shadow().querySelector('input')).not.toBeNull();
    view.configure({ mode: 'hidden' }); await flush();
    expect(shadow().querySelector('.dil-root')!.textContent).toContain('费用试算，每人29。');
    expect(shadow().querySelector('input')).toBeNull(); expect(harness.instances[0]!.disposed).toBe(true);
  });

  it.each(['default', 'host'])('replaces %s fallback on recovery and preserves subsequent input state', async (renderer) => {
    const cleanup = vi.fn(), error = vi.fn();
    const startRunner = harness.TestSandbox.prototype.createRunner;
    vi.spyOn(harness.TestSandbox.prototype, 'createRunner').mockImplementationOnce(function (this: any) {
      this.callbacks.onFailure({ message: 'worker source is empty' }, 'worker_create');
    });
    vi.spyOn(harness.TestSandbox.prototype, 'setCompiledDil').mockImplementationOnce(function (this: any, payload: any) {
      startRunner.call(this, 'm1', payload);
    });
    const view = create({ motion: false, onError: error, ...(renderer === 'host' ? {
      markdownRenderer: (node: HTMLElement, source: string) => { node.textContent = source; return cleanup; },
    } : {}) });
    const source = '{@body const [name,setName] = DIL.useState("initial")}\n<column><text>Recovery result</text><input key="field" value={name} onChange={setName}/></column>';
    await update(view, source, 'm1', true);
    const body = shadow().querySelector('.dil-root')!;
    expect(body.textContent).toContain('Recovery result');
    expect(body.querySelector('input')).toBeNull();
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ code: 'sandbox-error' }));

    await update(view, source + '\n', 'm1', true);
    expect(body.textContent!.split('Recovery result')).toHaveLength(2);
    const field = body.querySelector('input')!;
    expect(field).not.toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(renderer === 'host' ? 1 : 0);
    field.focus(); await input(field, 'edited');
    harness.instances[0].callbacks.onFailure({ message: 'temporary failure' }, 'event');
    harness.instances[0].callbacks.onSnapshot({ error: { message: 'temporary render error' } });
    await update(view, source + '\n<text>Finished</text>');
    expect(body.querySelector('input')).toBe(field);
    expect(shadow().activeElement).toBe(field);
    expect(field.value).toBe('edited');
    expect(view.getState()).toMatchObject({ name: 'edited' });
    expect(body.textContent!.split('Recovery result')).toHaveLength(2);
    view.destroy();
    expect(cleanup).toHaveBeenCalledTimes(renderer === 'host' ? 1 : 0);
  });

  it('hides/replaces component subtrees before mounting and supports trusted custom factories', async () => {
    const view = create({ componentPolicy: { slider: 'hide', button: 'fallback' }, renderers: {
      title: () => { const node = document.createElement('h2'); return { node, childHost: null, update() { node.textContent = 'Custom title'; } }; },
    } });
    await update(view);
    expect(shadow().querySelector('input')).toBeNull(); expect(shadow().querySelector('button')).toBeNull();
    expect(shadow().textContent).toContain('此组件已禁用'); expect(shadow().querySelector('h2')!.textContent).toBe('Custom title');
  });

  it('keeps keyed input identity and focus when a new sibling is inserted before it', async () => {
    const view = create();
    const source = '{@body const [name,setName] = DIL.useState("")}<box><input key="field" value={name} onChange={setName}/></box>';
    await update(view, source); const field = shadow().querySelector('input') as HTMLInputElement;
    field.focus(); await input(field, 'Alice'); field.setSelectionRange(2, 2);
    await update(view, source.replace('<box>', '<box><text key="new">Added</text>'), 'm1', true);
    expect(shadow().querySelector('input')).toBe(field);
    expect(shadow().activeElement).toBe(field); expect(field.selectionStart).toBe(2);
  });

  it('blocks host actions from model initialization and unsafe URLs', async () => {
    const action = vi.fn(), error = vi.fn(), view = create({ onAction: action, onError: error });
    await update(view, '{@body GenUI.issueNewTurn("auto")}<button onClick={()=>GenUI.openUrl("javascript:alert(1)")}>Bad</button>');
    expect(action).not.toHaveBeenCalled();
    shadow().querySelector('button')!.click(); await flush();
    expect(action).not.toHaveBeenCalled(); expect(error.mock.calls.at(-1)![0].code).toBe('invalid-action-url');
  });

  it('supports explicit plain Markdown without a sandbox and prevents raw HTML execution', async () => {
    const view = create(); view.update({ messageId: 'plain', text: plain + '\n<script>window.pwned=true</script>', format: 'markdown' });
    expect(shadow().querySelector('strong')!.textContent).toBe('加粗');
    expect(shadow().querySelector('script')).toBeNull(); expect(harness.instances.length).toBe(0);
    expect((window as any).pwned).toBeUndefined();
  });

  it('disconnects chart observers, aborts pending actions and is idempotent on destroy', async () => {
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() { disconnect(); } });
    const action = vi.fn(), view = create({ onAction: action }); await update(view);
    shadow().querySelector('button')!.click(); await flush();
    view.destroy(); view.destroy();
    expect(disconnect).toHaveBeenCalled(); expect(action.mock.calls[0][0].signal.aborted).toBe(true);
    expect(container.children.length).toBe(0);
    expect(() => view.update({ messageId: 'gone', text: '' })).toThrow(/destroyed/);
    vi.unstubAllGlobals();
  });
});
