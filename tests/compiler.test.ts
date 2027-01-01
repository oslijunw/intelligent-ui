import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { compileSource } from '../src/compiler';
import harness from './worker-harness.cjs';
import { componentNames } from '../src/catalog';
import { calculator, scenarios } from './fixtures';

const payload = (result: ReturnType<typeof compileSource>) => ({ compiledDil: result.code, constants: result.constants, appData: result.appData });

describe('DIL compiler and actual sandbox runtime', () => {
  it('recovers a quote in place of a closing callback brace without consuming siblings or string arguments', async () => {
    const src = `{@body const [n,setN]=DIL.useState(0)}
<column>
<button onClick={()=>setN(1)">一</button>
<button onClick={()=>setN(">")}>二</button>
<button onClick={() => {setN(3)}">三</button>
<text>{n}</text></column>`;
    const result = compileSource(src);
    expect(result.diagnostics.map(d => [d.code, d.line])).toEqual([['missing_attribute_brace', 3], ['missing_attribute_brace', 5]]);
    const worker = harness.createWorkerHarness();
    worker.createRunner('callbacks', payload(result));
    for (const [idx, value] of ['1', '>', '3'].entries()) {
      const buttons = harness.nodes(worker.latest.tree, 'button');
      expect(buttons).toHaveLength(3);
      worker.trigger(buttons[idx].p.onClick.__dilFn, []);
      await worker.flush();
      expect(harness.text(worker.latest.tree)).toBe('一二三' + value);
    }
  });

  it('keeps JS statement boundaries, nested scopes and named state after a function declaration', () => {
    const result = compileSource(`<column>{@body
function format(x) { return "value;" + x; }
// comment with ; and DIL.useState
const [capacity,setCapacity] = DIL.useState(300)
const caption = format(capacity)
}
<title>{caption}</title>
{#each [1,2] as n}{@body
function twice(x) { return x * 2 }
const item = twice(n)
}<text>{item}</text>{/each}<text>{typeof item}</text></column>`);
    expect(result.stateKeys).toEqual(['capacity']);
    expect(result.diagnostics).toEqual([]);
    const worker = harness.createWorkerHarness();
    worker.createRunner('statements', payload(result));
    expect(harness.text(worker.latest.tree)).toBe('value;30024undefined');
  });

  it.each([false, true])('skips JSX comments without touching code or evaluating hidden markup (host=%s)', preserveMarkdown => {
    const input = `<column>{/* <button>隐藏</button> {@body const secret=2} */}
<title>火星基地</title>
<text>左{/* 内部注释 */}右</text>
<code>{/* 保留源码 */}</code>
<text>{typeof secret}</text></column>`;
    const worker = harness.createWorkerHarness();
    const stable = compileSource(input, { preserveMarkdown });
    expect(stable.diagnostics).toEqual([]);
    worker.createRunner('comments', payload(stable));
    expect(harness.text(worker.latest.tree)).toBe('火星基地左右{/* 保留源码 */}undefined');
    const unfinished = compileSource('<column><title>起点</title>{/* <button>隐藏</button>', { streaming: true, preserveMarkdown });
    worker.setCompiledDil(payload(unfinished));
    expect(harness.text(worker.latest.tree)).toBe('起点');
    expect(unfinished.diagnostics).toContainEqual(expect.objectContaining({code:'unterminated_comment'}));
  });

  it('uses row-local SVG coordinates, repeats sparse arrays and keeps SVG text in its namespace', () => {
    const source = `<column>
    {@body const buildings = [{x:1},{x:22}]}
    <svg viewBox="0 0 100 100">
      {/* 线路 */}
      {#each buildings as b}
        {@body const x = b.x + 1}
        <line x1={x} x2={x+10}/>
        {#if x > 1}{@body const dots = 3}
          {#each Array(dots) as _, i}<g>{@body const xp = x+i}<circle cx={xp} cy={4} r={1}/></g>{/each}
        {/if}
        <text x={x} y={20}>{x}</text>
      {/each}
    </svg><text>{typeof xp}</text></column>`;
    const result = compileSource(source), worker = harness.createWorkerHarness();
    worker.createRunner('svg-scopes', payload(result));
    expect(result.diagnostics).toEqual([]);
    expect(harness.nodes(worker.latest.tree, 'line').map((n: any) => n.p.x1)).toEqual([2,23]);
    expect(harness.nodes(worker.latest.tree, 'circle').map((n: any) => n.p.cx)).toEqual([2,3,4,23,24,25]);
    expect(harness.nodes(worker.latest.tree, 'svg-text').map(harness.text)).toEqual(['2','23']);
    expect(harness.text(harness.nodes(worker.latest.tree, 'text')[0])).toBe('undefined');
  });

  it.each([false, true])('collects layout declarations before implicit state repair (host=%s)', preserveMarkdown => {
    const source = `{@body const base = 1000000}
<Column>
  <card><row><box>{@body const [amount,setAmount] = DIL.useState(base)}</box></row></card>
  <grid><grid-item>{@body const [rate,setRate] = DIL.useState(3.85)}</grid-item></grid>
  {@body const [years,setYears] = DIL.useState(30)}
  {@body const months = 12 * years}
  {@body const monthly = DIL.useMemo(() => {
    const r = rate / 1200;
    return Math.round(amount * r / (1 - Math.pow(1 + r, -months)));
  }, [amount,rate,months])}
  <slider min={100000} value={amount} onChange={setAmount}/>
  <slider min={0} value={rate} onChange={setRate}/>
  <slider min={1} value={years} onChange={setYears}/>
  <title text="月供"/><text text={monthly}/>
</Column>
{@body const total = monthly * months}
<badge text={total}/>`;
    const result = compileSource(source, { preserveMarkdown });
    expect(result.diagnostics).toEqual([]);
    expect(result.stateKeys).toEqual(['amount', 'rate', 'years']);
    const worker = harness.createWorkerHarness();
    worker.createRunner('loan', payload(result));
    const tree = worker.latest.tree;
    expect(harness.nodes(tree, 'slider').map((n: any) => n.p.value)).toEqual([1000000, 3.85, 30]);
    expect(harness.text(harness.nodes(tree, 'text')[0])).toBe('4688');
    expect(harness.text(harness.nodes(tree, 'badge')[0])).toBe(String(4688 * 360));
  });

  it('keeps branch and row bindings local, including nested layouts and shadowed names', () => {
    const source = `{@body const label = "outer"}
<column>
  {#each [1,2] as row, i}
    <card>{@body const label = row + i}
      {#if row === 1}<row>{@body const inner = label + 9}<label text={inner}/></row>
      {:else}{@body const inner = label * 10}<label text={inner}/>{/if}
      <text text={label}/>
    </card>
  {/each}
  <caption text={label}/><badge text={typeof inner}/>
</column>`;
    const result = compileSource(source), worker = harness.createWorkerHarness();
    worker.createRunner('scope', payload(result));
    expect(result.diagnostics).toEqual([]);
    expect(harness.nodes(worker.latest.tree, 'label').map(harness.text)).toEqual(['10', '30']);
    expect(harness.nodes(worker.latest.tree, 'text').map(harness.text)).toEqual(['1', '3']);
    expect(harness.text(harness.nodes(worker.latest.tree, 'caption')[0])).toBe('outer');
    expect(harness.text(harness.nodes(worker.latest.tree, 'badge')[0])).toBe('undefined');
  });

  it('keeps literal text opaque, prioritizes existing children and respects custom renderers', () => {
    const source = '<card><TITLE text="{literal} <button>code</button>"/><label text="ignored">shown</label>'
      + '<code><text text="literal"/>{@body const hidden=42}</code><caption text={typeof hidden}/></card>';
    const result = compileSource(source, { preserveMarkdown: true }), worker = harness.createWorkerHarness();
    worker.createRunner('literal-title', payload(result));
    expect(harness.nodes(worker.latest.tree, 'button')).toHaveLength(0);
    expect(harness.text(harness.nodes(worker.latest.tree, 'title')[0])).toBe('{literal} <button>code</button>');
    expect(harness.text(harness.nodes(worker.latest.tree, 'label')[0])).toBe('shown');
    expect(harness.text(harness.nodes(worker.latest.tree, 'caption')[0])).toBe('undefined');
    const custom = compileSource('<title text="unchanged"/>', { componentNames: ['Title'] });
    worker.setCompiledDil(payload(custom));
    expect(harness.nodes(worker.latest.tree, 'title')[0].p.text).toBe('unchanged');
    const layout = compileSource('<card><title text="静态"/><text text="123"/></card>', { staticLayout: true });
    expect(harness.text(layout.staticTree)).toBe('静态123');
    expect(layout.fallbackMarkdown).toContain('静态');
  });

  it.each([false, true])('retains SVG namespace context through every streamed prefix (Markdown=%s)', preserveMarkdown => {
    const source = '<text>图外文字</text><SVG viewBox="0 0 120 80"><g>{#if true}<TEXT x="10" y="20">归属核对</TEXT>{/if}{#each [1,2] as n}<text x="10" y={n*20+20}>{n}</text>{/each}</g></svg><text>图后文字</text>';
    const worker = harness.createWorkerHarness();
    for (let length = 0; length <= source.length; length++) {
      const result = compileSource(source.slice(0, length), { preserveMarkdown, streaming: true });
      if (!length) worker.createRunner('svg-text-stream', payload(result)); else worker.setCompiledDil(payload(result));
      for (const svg of harness.nodes(worker.latest.tree, 'svg')) {
        expect(harness.nodes(svg, 'text')).toHaveLength(0);
        expect(harness.nodes(svg, 'markdown-fragment')).toHaveLength(0);
      }
    }
    expect(harness.nodes(worker.latest.tree, 'svg-text')).toHaveLength(3);
    expect(harness.nodes(worker.latest.tree, 'text')).toHaveLength(2);
    expect(harness.text(worker.latest.tree)).toBe('图外文字归属核对12图后文字');
    expect(worker.messages.filter((message: any) => message.kind === 'failure')).toEqual([]);
  });

  it('normalizes every advertised tag without changing attributes or code literals', () => {
    for (const name of componentNames) {
      if (name === 'AppBlock') continue; // Its body is extracted before ordinary parsing.
      for (const tag of [name.toUpperCase(), name.replace(/[a-z]/g, (c, i) => i % 2 ? c : c.toUpperCase())]) {
        const result = compileSource(`<${tag} title="Keep CASE"/>`), worker = harness.createWorkerHarness();
        worker.createRunner('tag', payload(result));
        expect(harness.nodes(worker.latest.tree, name), tag).toHaveLength(1);
        expect(result.requiredComponents, tag).toEqual([]);
        expect(harness.nodes(worker.latest.tree, name)[0].p.title).toBe('Keep CASE');
      }
    }
    const source = '{@body const Message = "<CARD>Keep CASE</CARD>"}<COLUMN><CODE>{Missing}<IMG src="Keep.JPG"></coDE><PRE><APPBlock>literal</APPBlock></pRe><TEXT>{Message}</text></column>';
    const result = compileSource(source), worker = harness.createWorkerHarness();
    worker.createRunner('literal-tags', payload(result));
    expect(result.diagnostics).toEqual([]);
    expect(harness.text(worker.latest.tree)).toBe('{Missing}<IMG src="Keep.JPG"><APPBlock>literal</APPBlock><CARD>Keep CASE</CARD>');
    expect(result.appBlocks).toEqual([]);
  });

  it('matches mixed closing tags and void tags without swallowing following siblings', () => {
    const result = compileSource('<COLUMN><Card><TEXT>A</text></cArD><BR></br><HR/><IMG src="Keep.JPG"></ImG><Text>B</TEXT></column><text>C</text>');
    const worker = harness.createWorkerHarness(); worker.createRunner('mixed-close', payload(result));
    expect(result.diagnostics).toEqual([]);
    expect(harness.nodes(worker.latest.tree, 'column')[0].c.map((node: any) => node.t)).toEqual(['card', 'br', 'hr', 'img', 'text']);
    expect(harness.text(worker.latest.tree)).toBe('ABC');
    expect(harness.nodes(worker.latest.tree, 'img')[0].p.src).toBe('Keep.JPG');
  });

  it.each(['chart', 'Chart', 'CHART', 'cHaRt'])('selects %s by props and reports conflicting chart interfaces', tag => {
    const content = `{chartType:"bar",xKey:"name",series:[{dataKey:"value"}],data:[{name:"A",value:2}]}`;
    const result = compileSource(`<${tag} content={${content}}/>`), worker = harness.createWorkerHarness();
    worker.createRunner('content-chart', payload(result));
    expect(harness.nodes(worker.latest.tree, 'chart')).toHaveLength(1);
    expect(result.code).toContain('DilChartContentPropShim');
    const native = compileSource(`<${tag} data={[{name:"A",value:2}]} series={[{type:"bar",dataKey:"value"}]}/>`);
    expect(native.code).not.toContain('DilChartContentPropShim');
    worker.setCompiledDil(payload(native));
    expect(harness.nodes(worker.latest.tree, 'chart')).toHaveLength(1);
    const conflict = compileSource(`<text>Before</text><${tag} content={${content}} data={[]}/><text>After</text>`);
    expect(conflict.diagnostics).toContainEqual(expect.objectContaining({ code: 'conflicting_chart_inputs' }));
    worker.setCompiledDil(payload(conflict));
    expect(harness.text(worker.latest.tree)).toContain('Before图表参数冲突');
    expect(harness.text(worker.latest.tree)).toContain('After');
    expect(harness.nodes(worker.latest.tree, 'chart')).toHaveLength(0);
  });

  it.each([false, true])('keeps interactive branches and following content after a stray SVG close (markdown=%s)', async preserveMarkdown => {
    const source = `{@body const [tab,setTab] = DIL.useState("map")}
{@body const [caseId,setCaseId] = DIL.useState("fj")}
{@body const samples = [{id:"fj",name:"福建",result:"PASS"},{id:"other",name:"其他",result:"REJECT"}]}
{@body const current = samples.find(s => s.id === caseId)}
<column>
<segmented-control value={tab} onChange={setTab} options={[{label:"映射链路",value:"map"},{label:"两样例对比",value:"cases"}]}/>
{#if tab === "map"}
<card><svg><svg-text><tspan>映射</tspan></tspan></svg-text><svg-text>链路</svg-text></svg></card>
{:else}
<row>{#each samples as sample}<button onClick={() => setCaseId(sample.id)}>{sample.name}</button>{/each}</row>
<table><table-row><table-cell>{current.name}</table-cell><table-cell>{current.result}</table-cell></table-row></table>
{/if}
<text>验证记录</text>
</column><text>后续内容</text>`;
    const result = compileSource(source, { preserveMarkdown }), worker = harness.createWorkerHarness();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: 'mismatched_tag', expected: 'svg-text', found: 'tspan' })]);
    worker.createRunner('stray-svg-close', payload(result));
    expect(harness.text(worker.latest.tree)).toContain('映射链路');
    expect(harness.text(worker.latest.tree)).toContain('验证记录');
    const selectTab = async (tab: string) => {
      worker.trigger(harness.nodes(worker.latest.tree, 'segmented-control')[0].p.onChange.__dilFn, [tab]);
      await worker.flush();
    };
    await selectTab('cases');
    expect(harness.nodes(worker.latest.tree, 'table')).toHaveLength(1);
    expect(harness.text(harness.nodes(worker.latest.tree, 'table')[0])).toBe('福建PASS');
    const other = harness.nodes(worker.latest.tree, 'button').find((node: any) => harness.text(node) === '其他');
    worker.trigger(other.p.onClick.__dilFn, []); await worker.flush();
    expect(harness.text(harness.nodes(worker.latest.tree, 'table')[0])).toBe('其他REJECT');
    await selectTab('map'); await selectTab('cases');
    expect(harness.text(harness.nodes(worker.latest.tree, 'table')[0])).toBe('其他REJECT');
    expect(harness.text(worker.latest.tree)).toContain('后续内容');
    expect(worker.messages.filter((m: any) => m.kind === 'failure')).toEqual([]);
  });

  it.each([
    ['</unknown><text>A</text></text><text>B</text>', 'AB'],
    ['<column><card><text>A</card><text>B</text></column><text>C</text>', 'ABC'],
    ['<column>{#if true}<card><text>A</column><text>B</text>', 'AB'],
    ['<column>{#each [1,2] as n}<card><text>{n}</column><text>B</text>', '12B'],
    ['<column>{#if false}<card><text>A</card>{:else}<text>B</text>{/if}<text>C</text></column>', 'BC'],
    ['<column><column><text>A</text></column><text>B</text></column><text>C</text>', 'ABC'],
  ])('recovers closing tags without consuming ancestor boundaries: %s', (source, expected) => {
    const result = compileSource(source), worker = harness.createWorkerHarness();
    worker.createRunner('ancestor-close', payload(result));
    expect(harness.text(worker.latest.tree)).toBe(expected);
    expect(result.diagnostics.some(d => d.code === 'invalid_program')).toBe(false);
    expect(worker.messages.filter((m: any) => m.kind === 'failure')).toEqual([]);
  });

  it('recovers every streamed prefix of stray and ancestor closing tags', () => {
    const source = '<column>{#if true}<card><svg><svg-text><tspan>A</tspan></tspan></svg-text></svg></card>{:else}<text>B</text>{/if}<row><text>C</column><text>D</text>';
    const worker = harness.createWorkerHarness();
    for (let end = 0; end <= source.length; end++) {
      const result = compileSource(source.slice(0, end), { preserveMarkdown: true, streaming: true });
      if (!end) worker.createRunner('close-stream', payload(result)); else worker.setCompiledDil(payload(result));
      expect(worker.messages.filter((m: any) => m.kind === 'failure' || (m.kind === 'response' && !m.ok))).toEqual([]);
    }
    expect(harness.text(worker.latest.tree)).toContain('ACD');
  });

  it('does not recover closing tags inside literal code or JavaScript strings', () => {
    const source = '{@body const value = "</column>"}\n<column><code></column></tspan></code><text>{value}</text><button onClick={()=>{const close="</column>"}}>After</button></column>';
    const result = compileSource(source), worker = harness.createWorkerHarness();
    expect(result.diagnostics).toEqual([]);
    worker.createRunner('literal-close', payload(result));
    expect(harness.text(worker.latest.tree)).toBe('</column></tspan></column>After');
  });

  it('recovers a missing outer attribute brace without losing the timeline or its interactions', async () => {
    const source = '{@body const [filter,setFilter] = DIL.useState("all")}\n'
      + '<column><title>Timeline</title><segmented-control value={filter} onChange={value=>{if(value!==filter){setFilter(value)}} options={[{label:"All",value:"all"},{label:"Issues",value:"issue"}]}/>'
      + '<svg viewBox="0 0 100 100"><circle cx={50} cy={50} r={10}/></svg><text>{filter}</text></column>';
    const result = compileSource(source), worker = harness.createWorkerHarness();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: 'missing_attribute_brace', action: 'recovered_parse' })]);
    worker.createRunner('timeline-recovery', payload(result));
    expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(1);
    const control = harness.nodes(worker.latest.tree, 'segmented-control')[0];
    expect(control.p.options).toHaveLength(2);
    worker.trigger(control.p.onChange.__dilFn, ['issue']); await worker.flush();
    expect(harness.text(worker.latest.tree)).toBe('Timelineissue');
    expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(1);
  });

  it('does not repair strings, nested callbacks or unfinished JavaScript as an attribute boundary', () => {
    const complete = '<button onClick={()=>{const text="} options={x}";if(/}/.test(text)){const value=`${text}>`; /* } */}}} title="action">Run</button><text>After</text>';
    expect(compileSource(complete).diagnostics).toEqual([]);
    for (const source of ['<button onClick={()=>{if(true){call()} title="x"/>', '<button onClick={()=>{const s=" options=']) {
      expect(compileSource(source).diagnostics.some(d => d.code === 'missing_attribute_brace')).toBe(false);
    }
    const worker = harness.createWorkerHarness();
    for (let end = 1; end <= complete.length; end++) {
      const compiled = compileSource(complete.slice(0, end));
      if (end === 1) worker.createRunner('attribute-stream', payload(compiled)); else worker.setCompiledDil(payload(compiled));
    }
    expect(worker.messages.filter((m: any) => m.kind === 'failure')).toEqual([]);
    expect(harness.text(worker.latest.tree)).toBe('RunAfter');
  });

  it('drops an incomplete control at its own close while preserving following controls and diagrams', () => {
    for (const broken of [
      '<segmented-control onChange={v=>{if(v){set(v)} options={[{value:"a",label:"A"}]}/>',
      '<button onClick={()=>{const text="</button>"; /* </button> */ const pattern=/<\\/button>/; if(true){call()} >Broken</button>',
    ]) {
      const result = compileSource('<text>Before</text>' + broken + '<svg viewBox="0 0 100 100"><circle r={10}/></svg><button>After</button>');
      expect(result.diagnostics).toEqual([expect.objectContaining({ code: 'invalid_attribute_element', action: 'dropped' })]);
      const worker = harness.createWorkerHarness(); worker.createRunner('local-failure', payload(result));
      expect(harness.nodes(worker.latest.tree, 'svg')).toHaveLength(1);
      expect(harness.nodes(worker.latest.tree, 'button')).toHaveLength(1);
      expect(harness.text(worker.latest.tree)).toBe('BeforeAfter');
    }
  });

  it('binds independent nested loop indices and diagnoses malformed bindings', () => {
    const source = '{@body const groups = [["a","b"],["c"]]}\n{#each groups as group, row}{#each group as item, col}<text key={item}>{row}:{col}:{item};</text>{/each}{/each}';
    const compiled = compileSource(source), worker = harness.createWorkerHarness();
    worker.createRunner('indices', { compiledDil: compiled.code, constants: compiled.constants, appData: compiled.appData });
    expect(harness.text(worker.latest.tree)).toBe('0:0:a;0:1:b;1:0:c;');
    const invalid = compileSource('{#each [1] as row, index, extra}<text>{row}</text>{/each}');
    expect(invalid.diagnostics).toContainEqual(expect.objectContaining({ code: 'invalid_each_binding' }));
  });
  it('streams every prefix of media, weighted layouts and app references without exposing source', () => {
    const source = '<grid columns={[3,2]} rowHeight={100}><grid-item rowSpan={2}><image src="attachment://att_image" aspectRatio="3/4"/></grid-item><grid-item><audio src="attachment://att_audio"/></grid-item><grid-item><video src="attachment://att_video"/></grid-item></grid>\n<app name="registered" version={1} data={{items:[1,2]}}/>';
    const worker = harness.createWorkerHarness();
    for (let length = 0; length <= source.length; length++) {
      const result = compileSource(source.slice(0, length));
      if (!length) worker.createRunner('media-stream', payload(result)); else worker.setCompiledDil(payload(result));
      expect(worker.messages.filter((message: any) => message.kind === 'failure' || (message.kind === 'response' && message.ok === false))).toEqual([]);
      expect(harness.text(worker.latest?.tree)).not.toContain('attachment://');
    }
    expect(harness.nodes(worker.latest.tree, 'app')).toHaveLength(1);
    expect(harness.nodes(worker.latest.tree, 'video')).toHaveLength(1);
  });

  for (const [name, source] of Object.entries(scenarios)) {
    it(`${name}: every character prefix compiles and executes, without leaking declarations`, () => {
      const worker = harness.createWorkerHarness();
      for (let length = 0; length <= source.length; length++) {
        const result = compileSource(source.slice(0, length));
        expect(() => new Script(result.code)).not.toThrow();
        if (!length) worker.createRunner(name, payload(result));
        else worker.setCompiledDil(payload(result));
        const failures = worker.messages.filter((message: any) => message.kind === 'failure' || (message.kind === 'response' && message.ok === false));
        if (failures.length) throw new Error(`${name} at prefix ${length}: ${JSON.stringify(failures.at(-1))}`);
        const displayed = harness.text(worker.latest?.tree);
        expect(displayed).not.toContain('{@body');
        expect(displayed).not.toContain('DIL.useState');
      }
      expect(worker.latest?.tree).not.toBeNull();
    }, 30000);
  }

  it('a bad expression or statement affects one element, keeping neighboring content', () => {
    const source = '{@body const broken = {a:}\n<box><text>before</text><text>{missing.deep}</text><text>after</text></box>';
    const result = compileSource(source), worker = harness.createWorkerHarness();
    worker.createRunner('broken', payload(result));
    expect(harness.text(worker.latest.tree)).toBe('before{missing.deep}after');
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });

  it.each([false, true])('preserves invalid body source and surrounding components without evaluating it (host=%s)', preserveMarkdown => {
    const fragments = ['{|请确认第二条宽带。|}', '{value + }', '{}', '{  customer.name  }', '{|<img src="x" onerror="alert(1)"> **原文**|}'];
    for (const fragment of fragments) {
      const result = compileSource(`<card><text>前文 ${fragment} 后文</text><button>继续</button></card>`, { preserveMarkdown });
      const worker = harness.createWorkerHarness(); worker.createRunner('recover', payload(result));
      expect(harness.text(worker.latest.tree), fragment).toBe(`前文 ${fragment} 后文继续`);
      expect(harness.nodes(worker.latest.tree, 'card')).toHaveLength(1);
      expect(harness.nodes(worker.latest.tree, 'button')).toHaveLength(1);
      expect(harness.nodes(worker.latest.tree, 'img')).toHaveLength(0);
      expect(harness.nodes(worker.latest.tree, 'bold')).toHaveLength(0);
      expect(worker.messages.filter((message: any) => message.kind === 'failure')).toEqual([]);
    }
  });

  it('defers failed and unfinished body expressions while streaming, then retains the exact source', () => {
    const worker = harness.createWorkerHarness();
    const source = '<text>前文 {|正文|}，{customer.name}，{value + } 后文</text>';
    for (let length = 0; length <= source.length; length++) {
      const result = compileSource(source.slice(0, length), { preserveMarkdown: true, streaming: true });
      if (!length) worker.createRunner('stream-recover', payload(result)); else worker.setCompiledDil(payload(result));
      expect(harness.text(worker.latest.tree)).not.toMatch(/正文|customer|value/);
    }
    expect(harness.text(worker.latest.tree)).toBe('前文 ，， 后文');
    worker.setCompiledDil(payload(compileSource(source, { preserveMarkdown: true, streaming: false })));
    expect(harness.text(worker.latest.tree)).toBe('前文 {|正文|}，{customer.name}，{value + } 后文');
    expect(worker.messages.filter((message: any) => message.kind === 'failure')).toEqual([]);
    for (const streaming of [true, false]) {
      worker.setCompiledDil(payload(compileSource('{@body const value=8}\n前文 {value', { streaming })));
      expect(harness.text(worker.latest.tree)).toBe(streaming ? '前文 ' : '前文 {value');
    }
  });

  it('keeps successful empty values empty and does not display failed attributes or statements as body text', () => {
    const result = compileSource('{@body const value=null}{@body const broken= }<text>A{value}{undefined}{false}B</text><input value={missing.value}/><text>C</text>');
    const worker = harness.createWorkerHarness(); worker.createRunner('empty-values', payload(result));
    expect(harness.text(worker.latest.tree)).toBe('ABC');
    expect(harness.nodes(worker.latest.tree, 'input')).toHaveLength(0);
  });

  it('retains working event handlers after a failing program update', async () => {
    const worker = harness.createWorkerHarness();
    worker.createRunner('retained', payload(compileSource(calculator)));
    const fn = harness.nodes(worker.latest.tree, 'slider')[0].p.onChange.__dilFn;
    worker.setCompiledDil({ compiledDil: 'throw new Error("broken")', constants: {}, appData: {} });
    worker.trigger(fn, [12]); await worker.flush();
    expect(harness.text(worker.latest.tree)).toContain('348.00');
  });

  it('exposes no IO globals to model code and does not poison host globals', () => {
    const source = '<text>{typeof fetch},{typeof document},{typeof window},{typeof WebSocket},{typeof importScripts},{typeof Function},{typeof setTimeout}</text>';
    const worker = harness.createWorkerHarness();
    worker.createRunner('isolation', payload(compileSource(source)));
    expect(harness.text(worker.latest.tree)).toBe('undefined,undefined,undefined,undefined,undefined,undefined,undefined');
    expect(typeof globalThis.Function).toBe('function');
    expect(Object.isFrozen(Object.prototype)).toBe(false);
  });

  it('the native catalog matches the shipped assets', () => {
    const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8'));
    expect(manifest.components).toEqual(componentNames);
  });

  it('an HTML fence is a literal code sample, even when it occupies the entire answer', () => {
    const worker = harness.createWorkerHarness();
    worker.createRunner('fence', payload(compileSource('```html\n' + calculator + '\n```')));
    expect(harness.text(worker.latest.tree)).toBe(calculator);
    expect(harness.nodes(worker.latest.tree, 'slider')).toHaveLength(0);
    expect(harness.text(worker.latest.tree)).not.toContain('```');
  });
});
