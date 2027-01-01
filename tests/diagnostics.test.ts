import { afterEach, describe, expect, it, vi } from 'vitest';
import harness from './worker-harness.cjs';
vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount, compileSource } from '../src/index';
import type { Options, DiagnosticEvent } from '../src/index';
import { DiagnosticReporter } from '../src/diagnostics';

const flush = async () => { await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
const views: ReturnType<typeof mount>[] = [];
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); vi.restoreAllMocks(); });
function start(options: Options = {}) {
  const container = document.createElement('div'); document.body.append(container);
  const events: DiagnosticEvent[] = [];
  const view = mount(container, { onDiagnostic: event => { events.push(event); }, ...options }); views.push(view);
  return { view, events, root: container.firstElementChild!.shadowRoot! };
}
const context = { messageId: 'm', sourceVersion: 1, streaming: false };
const payload = (source: string, sourceVersion = 1, streaming = false) => {
  const result = compileSource(source);
  return { compiledDil: result.code, constants: result.constants, appData: result.appData, diagnostics: { enabled: true, sourceVersion, streaming } };
};

describe('structured diagnostics through the actual compiler and Worker', () => {
  it('isolates destructuring, separate declarators and failed hooks while preserving later slots', async () => {
    const { view, root, events } = start();
    const source = `{@body
const { rows: [item], ...rest } = missing.data;
const [a, b = missing.b] = [1];
const first = 12, bad = missing.amount, last = first + 5;
const [broken, setBroken] = DIL.useState(missing.initial);
const [lazy,setLazy] = DIL.useState(() => missing.initial);
const ref = DIL.useRef(missing.initial);
const apply = DIL.useCallback(() => 1, [missing.dep]);
const [qty,setQty] = DIL.useState(3);
const memo = DIL.useMemo(() => last * qty, [qty]);
}
<column gap={missing.gap}><text>单价{last}</text><button onClick={()=>setQty(qty+1)}>加一</button>
<text>合计{memo}</text><text>{item}/{b}/{broken}/{lazy}/{ref.current}/{apply()}</text></column>`;
    view.update({ messageId: 'guards', text: source });
    await flush();
    expect(root.textContent).toContain('单价17加一合计51');
    expect(view.getState()).toEqual({ qty: 3 });
    expect(events.some(e => e.code === 'evaluation_failed')).toBe(false);
    expect(events.some(e => e.code === 'attribute_failed' && e.location?.line === 12)).toBe(true);
    const button = root.querySelector('button')!;
    button.click(); await flush();
    expect(root.textContent).toContain('合计68');
    view.update({ messageId: 'guards', text: source.replace('missing.data', '{rows:[7]}').replace('missing.b','9')
      .replaceAll('missing.initial','6').replace('missing.dep','1').replace('missing.amount','2').replace('missing.gap','2') });
    await flush();
    expect(root.querySelector('button')).toBe(button);
    expect(root.textContent).toContain('合计687/9/6/6/6/1');
    expect(view.getState()).toEqual({broken:6,lazy:6,qty:4});
  });

  it('keeps the active program on duplicate declarations until a valid revision or a new message', async () => {
    const { view, root, events } = start();
    const ui = '{@body const [n,setN]=DIL.useState(2)}<button onClick={()=>setN(n+1)}>计数{n}</button>';
    view.update({messageId:'live',text:ui,streaming:true}); await flush();
    const button = root.querySelector('button')!;
    for (const streaming of [true,false]) {
      view.update({messageId:'live',text:ui+'\n{@body const n=8}',streaming}); await flush();
      expect(root.querySelector('button')).toBe(button);
    }
    expect(events).toContainEqual(expect.objectContaining({code:'render_recovery',action:'retained'}));
    expect(root.querySelector('.dil-root')?.getAttribute('aria-busy')).toBe('false');
    button.click(); await flush();
    expect(button.textContent).toBe('计数3');
    view.update({messageId:'live',text:ui+'<text>恢复</text>'}); await flush();
    expect(root.textContent).toContain('计数3恢复');
    expect(root.querySelector('button')).toBe(button);
    view.update({messageId:'other',text:ui+'\n{@body const n=8}'}); await flush();
    expect(root.querySelector('button')).toBeNull();
    expect(root.textContent).not.toContain('计数3');
  });

  it('keeps presentation failures local and never enables an invalid action', async () => {
    const {view,root,events} = start();
    view.update({messageId:'props',text:`<card padding={bad.spacing}><title>可见</title>
<button onClick={bad.click}>失败</button><button disabled={bad.disabled} onClick={()=>{}}>禁用</button>
<button onClick={()=>{}}>正常</button><text>结尾</text></card>`});
    await flush();
    expect(root.textContent).toContain('可见失败禁用正常结尾');
    expect([...root.querySelectorAll('button')].map(b => b.disabled)).toEqual([true,true,false]);
    expect(events.filter(e => e.code==='attribute_failed')).toHaveLength(3);
  });

  it('restores only rejected input values, without blurring or replacing focused controls', async () => {
    const {view,root} = start();
    view.update({messageId:'input-rollback',text:`{@body const [n,setN]=DIL.useState(2)}
<slider min={1} max={10} value={n} onChange={v=>{setN(v);bad()}}/>
<input value={n} onChange={v=>{setN(v);bad()}}/><text>数值{n}</text>`});
    await flush();
    const inputs = root.querySelectorAll('input');
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      input.focus();
      input.value = '8';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      await flush();
      expect(input.value).toBe('2');
      expect(root.activeElement).toBe(input);
      expect(view.getState()).toEqual({n:2});
      expect(root.textContent).toContain('数值2');
    }
  });

  it('rolls back failed event writes and discards uncommitted host actions', async () => {
    const onAction = vi.fn(), onStateChange = vi.fn();
    const { view, root, events } = start({ onAction, onStateChange });
    view.update({messageId:'rollback',text:`{@body const [n,setN]=DIL.useState(1)}
<button onClick={()=>{setN(90);GenUI.issueNewTurn("隐藏内容");bad()}}>失败</button>
<button onClick={()=>setN(n+1)}>正常</button><text>数值{n}</text>`});
    await flush(); onStateChange.mockClear();
    const buttons=root.querySelectorAll('button');
    buttons[0].click(); await flush();
    expect(onAction).not.toHaveBeenCalled();
    expect(onStateChange).not.toHaveBeenCalled();
    expect(events.some(event=>event.code==='event_failed')).toBe(true);
    expect(root.textContent).toContain('数值1');
    expect(view.getState()).toEqual({n:1});
    buttons[1].click(); await flush();
    expect(view.getState()).toEqual({n:2});
    expect(root.textContent).toContain('数值2');
  });

  it('isolates a failed simulation and retains controls on later source repairs', async () => {
    const { view, events, root } = start();
    const source = `<column>
{/* ===== 模拟计算 ===== */}
{@body const [cap,setCap] = DIL.useState(1200)}
{@body const simulate = () => {
  for (let h = 0; h < 48; h++) { const effStorageCap = cap }
  return {effStorageCap}
}}
{@body const sim = DIL.useMemo(() => simulate(), [cap])}
{@body const trend = DIL.useMemo(() => sim.hours.map(x => x.power), [sim])}
<title text={sim.effStorageCap}/>
<slider value={cap} onChange={setCap} min={200} max={5000} label="储能"/>
<text color={badColor.value}>后续内容</text>
</column>`;
    view.update({ messageId: 'mars', text: source });
    await flush();
    expect(root.querySelector('.dil-title')?.textContent).toBe('—');
    expect(root.textContent).toContain('后续内容');
    const slider = root.querySelector<HTMLInputElement>('input[type=range]')!;
    expect(slider.value).toBe('1200');
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'memo_failed', phase: 'evaluate', stage: 'memo', location: { line: 8, column: 1 } }),
      expect.objectContaining({ code: 'attribute_failed', location: { line: 12, column: 13 } }),
    ]));
    expect(JSON.stringify(events)).not.toMatch(/effStorageCap|badColor|1200|模拟计算/);
    expect(events.some(e => e.phase === 'sandbox' && e.level === 'error')).toBe(false);
    slider.value = '1500';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    const repaired = source.replace('return {effStorageCap}', 'return {effStorageCap:cap,hours:[]}').replace('badColor.value', '"secondary"');
    view.update({ messageId: 'mars', text: repaired });
    await flush();
    expect(root.querySelector('.dil-title')?.textContent).toBe('1500');
    expect(root.querySelector('input')).toBe(slider);
    expect(view.getState()).toMatchObject({ cap: 1500 });
  });

  it('classifies startup, evaluation and timeout errors without hiding working controls', async () => {
    const { view, events, root } = start();
    view.update({ messageId: 'm', text: '<button onClick={()=>{}}>工作中</button>' });
    await flush();
    const sandbox = harness.instances.at(-1)!;
    const button = root.querySelector('button');
    expect(button).not.toBeNull();
    for (const [stage, phase, code] of [
      ['worker_create', 'sandbox', 'sandbox_start_failed'], ['evaluate', 'evaluate', 'evaluation_failed'],
      ['timeout', 'sandbox', 'render_timeout'], ['quarantine', 'sandbox', 'sandbox_quarantined'],
    ]) {
      sandbox.callbacks.onFailure(new Error('private fragment'), stage);
      expect(root.querySelector('button')).toBe(button);
      expect(events).toContainEqual(expect.objectContaining({ phase, code, stage }));
    }
    expect(JSON.stringify(events)).not.toContain('private fragment');
  });

  it('locates failed text props and scoped declarations without hiding neighbors or leaking source', async () => {
    const { view, events, root } = start();
    const source = `<column>
{@body const problem = missing.key}
<title text={privateData + }/>
<caption text={unavailable.value}/>
{#each [1,2] as item}
<card>{@body const [qty,setQty] = DIL.useState(item)}<slider value={qty} onChange={setQty}/></card>
{/each}
<badge text="正常"/>
</column>`;
    const result = compileSource(source);
    expect(result.stateKeys).toEqual([]);
    view.update({ messageId: 'case', text: source }); await flush();
    expect(root.textContent).toContain('正常');
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ phase: 'compile', code: 'scoped_hook', action: 'dropped', stage: 'statement', location: { line: 6, column: 7 } }),
      expect.objectContaining({ phase: 'compile', code: 'invalid_expression', action: 'replaced', stage: 'expression', location: { line: 3, column: 13 } }),
      expect.objectContaining({ phase: 'evaluate', code: 'expression_failed', stage: 'statement', location: { line: 2, column: 1 } }),
      expect.objectContaining({ phase: 'evaluate', code: 'expression_failed', stage: 'expression', location: { line: 4, column: 15 } }),
    ]));
    expect(JSON.stringify(events)).not.toMatch(/privateData|missing|unavailable|qty|item/);
  });

  it('skips unsupported nested statements and unselected branches without side effects', async () => {
    const { view, events, root } = start();
    const text = '{@body let n=1}<box>{@body n++}{#if false}{@body const value=missing.key}<text text={value}/>{/if}<title text={n}/></box>';
    view.update({ messageId: 'm', text }); await flush();
    expect(root.querySelector('.dil-title')?.textContent).toBe('1');
    expect(events.some(e => e.code === 'unsupported_statement_scope')).toBe(true);
    expect(events.filter(e => e.phase === 'evaluate')).toEqual([]);
  });

  it('reports repairs and dropped statements once, without onError or private source', async () => {
    const onError = vi.fn(); const { view, events } = start({ onError });
    const source = '<input value={privateName} onChange={setPrivateName}/>\n{@body const secret = {token:}}\n<text>OK</text>';
    view.update({ messageId: 'm', text: source, streaming: false }); await flush();
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ phase: 'compile', code: 'implicit_state', action: 'declared', location: { line: 1, column: 1 } }),
      expect.objectContaining({ phase: 'compile', code: 'invalid_statement', action: 'dropped', location: { line: 2, column: 1 } }),
    ]));
    const count = events.filter(e => e.phase === 'compile').length;
    view.update({ messageId: 'm', text: source, streaming: false }); await flush();
    expect(events.filter(e => e.phase === 'compile')).toHaveLength(count);
    expect(JSON.stringify(events)).not.toMatch(/privateName|secret|token|snippet|stack/);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports replacement and whole-program fallback without exposing invalid snippets', async () => {
    const { view, events } = start({ mode: 'fallback' });
    view.update({ messageId: 'expression', text: '<text>{1 + }</text>' });
    expect(events).toContainEqual(expect.objectContaining({ phase: 'compile', code: 'invalid_expression', action: 'replaced' }));
    view.update({ messageId: 'program', text: '{@body const n = 1}\n{@body const n = 2}\n<text>{n}</text>' });
    expect(events).toContainEqual(expect.objectContaining({ phase: 'compile', code: 'invalid_program', action: 'fallback' }));
  });

  it('reports statement failures and the exact expression retained as body text', async () => {
    const onError = vi.fn(); const { view, events, root } = start({ onError });
    const source = '{@body const total = missing.value}\n{@body missing.action()}\n<text>Before</text>\n<text>{missing.deep}</text>\n<text>After</text>';
    view.update({ messageId: 'm', text: source }); await flush();
    const failed = events.filter(e => e.code === 'expression_failed');
    expect(failed).toEqual(expect.arrayContaining([
      expect.objectContaining({ phase: 'evaluate', stage: 'statement', action: 'fallback', sourceVersion: 1, location: { line: 1, column: 1 } }),
      expect.objectContaining({ stage: 'statement', location: { line: 2, column: 1 } }),
      expect.objectContaining({ stage: 'expression', location: { line: 4, column: 7 } }),
    ]));
    expect(root.textContent).toContain('Before'); expect(root.textContent).toContain('After');
    expect(JSON.stringify(events)).not.toMatch(/missing|deep|total/); expect(onError).not.toHaveBeenCalled();
  });

  it('suppresses provisional compilation and evaluation until the final update', async () => {
    const { view, events } = start();
    for (const text of ['<text>{miss', '<text>{missing.deep}', '<text>{missing.deep}</text>']) {
      view.update({ messageId: 'm', text, streaming: true }); await flush();
    }
    expect(events.filter(e => e.phase === 'compile' || e.phase === 'evaluate')).toEqual([]);
    view.update({ messageId: 'm', text: '<text>{missing.deep}</text>', streaming: false }); await flush();
    expect(events).toContainEqual(expect.objectContaining({ code: 'expression_failed', level: 'warn', sourceVersion: 3, streaming: false }));
  });

  it('optionally reports provisional failures as debug and confirms them after streaming', async () => {
    const { view, events } = start({ diagnostics: { streaming: true } });
    const text = '<text>{missing.deep}</text>';
    view.update({ messageId: 'm', text, streaming: true }); await flush();
    expect(events).toContainEqual(expect.objectContaining({ code: 'expression_failed', level: 'debug', streaming: true }));
    view.update({ messageId: 'm', text, streaming: false }); await flush();
    expect(events).toContainEqual(expect.objectContaining({ code: 'expression_failed', level: 'warn', streaming: false }));
  });

  it('maps evaluation locations past AppBlock substitutions to original source', async () => {
    const { view, events } = start({ appBlocks: false });
    const source = '<AppBlock title="Private title" app_block_id="example">\n<div>not executed</div>\n</AppBlock>\n<text>{missing.deep}</text>';
    view.update({ messageId: 'm', text: source }); await flush();
    expect(events).toContainEqual(expect.objectContaining({ code: 'expression_failed', location: { line: 4, column: 7 } }));
    expect(JSON.stringify(events)).not.toContain('Private title');
  });

  it('reports a still-incomplete final source but not a repaired streaming prefix', async () => {
    const { view, events } = start({ mode: 'fallback' });
    view.update({ messageId: 'm', text: '<text>half', streaming: true });
    expect(events.filter(e => e.phase === 'compile')).toEqual([]);
    view.update({ messageId: 'm', text: '<text>half', streaming: false });
    expect(events).toContainEqual(expect.objectContaining({ phase: 'compile', code: 'unclosed_tag', level: 'warn', streaming: false }));
    const clean = start();
    clean.view.update({ messageId: 'clean', text: '<text>{1 +', streaming: true }); await flush();
    clean.view.update({ messageId: 'clean', text: '<text>{1 + 2}</text>', streaming: false }); await flush();
    expect(clean.events.filter(e => e.phase === 'compile' || e.phase === 'evaluate')).toEqual([]);
  });

  it('does not report literal source, explicit Markdown or valid code examples as evaluation failures', async () => {
    const { view, events } = start();
    for (const text of ['```html\n<text>{missing.deep}</text>\n```', '`{missing.deep}`', '{"source":"<text>{missing.deep}</text>"}']) {
      view.update({ messageId: text, text }); await flush();
    }
    view.update({ messageId: 'markdown', text: '<text>{missing.deep}</text>', format: 'markdown' }); await flush();
    expect(events.filter(e => e.phase === 'evaluate')).toEqual([]);
  });

  it('reports policy decisions separately from failures and keeps legacy onError', async () => {
    const onError = vi.fn(); const { view, events } = start({ onError, componentPolicy: { card: 'hide' } });
    view.update({ messageId: 'm', text: '<card><text>hidden</text></card><app name="private-app"/>' }); await flush();
    expect(events).toContainEqual(expect.objectContaining({ phase: 'render', level: 'info', code: 'component_policy', action: 'hidden' }));
    expect(events).toContainEqual(expect.objectContaining({ phase: 'render', level: 'error', code: 'app-unavailable' }));
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'app-unavailable', messageId: 'm' }));
    expect(JSON.stringify(events)).not.toContain('private-app');
  });

  it('keeps source versions on late Worker diagnostics and ignores a disposed message', async () => {
    const { view, events } = start();
    view.update({ messageId: 'first', text: '<text>First</text>' }); await flush();
    const sandbox = harness.instances.at(-1)!;
    view.update({ messageId: 'first', text: '<text>Second</text>' }); await flush();
    sandbox.callbacks.onProtocol({ dir: 'frame:diag', kind: 'evaluate:fallback', detail: { sourceVersion: 1, streaming: false, count: 1, boundary: 'element', location: { line: 1, column: 1 }, message: 'secret' } });
    expect(events.at(-1)).toMatchObject({ messageId: 'first', sourceVersion: 1, code: 'expression_failed' });
    view.update({ messageId: 'next', text: '<text>Next</text>' }); await flush();
    const count = events.length;
    sandbox.callbacks.onProtocol({ dir: 'frame:diag', kind: 'evaluate:fallback', detail: { sourceVersion: 1, streaming: false } });
    expect(events).toHaveLength(count);
  });

  it('retains the failure stage without logging error text or state', async () => {
    const onError = vi.fn(); const { view, events } = start({ onError });
    view.update({ messageId: 'm', text: '<text>Working</text>' }); await flush();
    harness.instances.at(-1)!.callbacks.onFailure(new Error('https://private.test/?token=secret'), 'event', { sourceVersion: 1, streaming: false });
    expect(events).toContainEqual(expect.objectContaining({ phase: 'evaluate', code: 'event_failed', stage: 'event', sourceVersion: 1 }));
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'sandbox-error' }));
    expect(events).toContainEqual(expect.objectContaining({ code: 'render_recovery', action: 'retained' }));
    expect(JSON.stringify(events)).not.toMatch(/private|token|secret/);
    expect(onError).toHaveBeenCalled();
  });

  it('allows configuring diagnostics without recreating apps or resetting state', async () => {
    const create = vi.fn(({ document }: any) => ({ node: document.createElement('div'), update() {}, destroy() {} }));
    const { view } = start({ onDiagnostic: undefined, apps: { probe: { version: 1, description: 'Probe', validate: () => true, create } } });
    const text = '{@body const [n,setN] = DIL.useState(3)}<app name="probe"/><text>{missing.deep}</text>';
    view.update({ messageId: 'm', text }); await flush();
    const sandbox = harness.instances.at(-1)!;
    const evaluate = vi.spyOn(sandbox, 'setCompiledDil');
    const diagnostic = vi.fn(); view.configure({ onDiagnostic: diagnostic }); await flush();
    expect(evaluate).not.toHaveBeenCalled();
    view.update({ messageId: 'm', text }); await flush();
    expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ code: 'expression_failed' }));
    expect(view.getState()).toEqual({ n: 3 }); expect(create).toHaveBeenCalledOnce();
    view.configure({ onDiagnostic: undefined }); await flush();
    const count = diagnostic.mock.calls.length;
    view.update({ messageId: 'm', text: text + '\nMore' }); await flush();
    expect(diagnostic).toHaveBeenCalledTimes(count);
  });
});

describe('diagnostic safety and budgets', () => {
  it('isolates throwing and rejecting consumers from rendering and onError', async () => {
    const onError = vi.fn();
    for (const onDiagnostic of [() => { throw new Error('logger'); }, async () => { throw new Error('async logger'); }]) {
      const { view, root } = start({ onDiagnostic, onError });
      view.update({ messageId: 'm', text: '<text>Before</text><text>{missing.deep}</text><text>After</text>' }); await flush();
      expect(root.textContent).toContain('Before'); expect(root.textContent).toContain('After');
    }
    expect(onError).not.toHaveBeenCalled();
  });

  it('bounds unique events and repeated deliveries, publishes cumulative counts and isolates mutation', () => {
    const events: DiagnosticEvent[] = [];
    const reporter = new DiagnosticReporter(() => ({ onDiagnostic: e => { events.push(structuredClone(e)); if (e.location) e.location.line = 999; } }));
    const input = { phase: 'evaluate' as const, level: 'warn' as const, code: 'expression_failed', action: 'fallback', location: { line: 1, column: 1 } };
    for (let i = 0; i < 1000; i++) reporter.emit(input, context);
    reporter.flush();
    expect(events.length).toBeLessThan(15); expect(events.at(-1)!.count).toBe(1000);
    expect(events.every(e => e.location?.line === 1)).toBe(true);
    for (let i = 2; i < 1000; i++) reporter.emit({ ...input, location: { line: i, column: 1 } }, context);
    expect(events.filter(e => e.code === 'diagnostics_limited')).toHaveLength(1);
    expect(events.length).toBeLessThanOrEqual(257);
    reporter.destroy(); const count = events.length; reporter.emit(input, context); expect(events).toHaveLength(count);
  });

  it('does not forward arbitrary protocol data or create recursive logging', () => {
    const callback = vi.fn(() => reporter.emit({ phase: 'render', level: 'warn', code: 'recursive', action: 'reported' }, context));
    const reporter = new DiagnosticReporter(() => ({ onDiagnostic: callback }));
    reporter.protocol({ dir: 'frame:diag', kind: 'secret', detail: { source: 'private' } }, context);
    expect(callback).not.toHaveBeenCalled();
    reporter.protocol({ dir: 'frame:diag', kind: 'recovery:decision', detail: { source: 'private' } }, context);
    expect(callback).toHaveBeenCalledOnce(); expect(JSON.stringify(callback.mock.calls)).not.toContain('private');
  });

  it('aggregates loop failures inside the Worker and disables reports when not requested', () => {
    const worker = harness.createWorkerHarness();
    const source = '{@body const rows = Array.from({length:1000},(_,i)=>i)}{#each rows as row}<text>{missing.deep}</text>{/each}';
    worker.createRunner('loop', payload(source));
    const reports = worker.messages.filter((m: any) => m.kind === 'diagnostic' && m.stage === 'evaluate');
    expect(reports).toHaveLength(1); expect(reports[0].detail.count).toBe(1000);
    expect(reports[0].detail).toMatchObject({ sourceVersion: 1, streaming: false, boundary: 'expression' });
    const quiet = harness.createWorkerHarness(); const result = payload(source); result.diagnostics.enabled = false;
    quiet.createRunner('quiet', result);
    expect(quiet.messages.filter((m: any) => m.stage === 'evaluate')).toEqual([]);
  });

  it('uses the executed source version after a rejected program revision', async () => {
    const worker = harness.createWorkerHarness();
    worker.createRunner('m', payload('{@body const [n,setN] = DIL.useState(0)}<button onClick={()=>setN(n+1)}>Next</button><text>{missing.deep}</text>'));
    const fn = harness.nodes(worker.latest.tree, 'button')[0].p.onClick.__dilFn;
    worker.setCompiledDil({ ...payload('<text>replacement</text>', 2), compiledDil: 'throw new Error("secret")' });
    worker.setDiagnostics({ enabled: true, sourceVersion: 2, streaming: false });
    worker.trigger(fn, []); await worker.flush();
    const reports = worker.messages.filter((m: any) => m.kind === 'diagnostic' && m.stage === 'evaluate');
    expect(reports.at(-1).detail.sourceVersion).toBe(1);
    expect(worker.latest.diagnostics.sourceVersion).toBe(1);
  });

  it('retains final diagnostics after a long provisional debug stream exhausts its budget', async () => {
    const { view, events } = start({ diagnostics: { streaming: true } });
    for (let i = 0; i < 140; i++) {
      view.update({ messageId: 'm', text: `<text>{missing.deep}</text> ${i}`, streaming: true }); await flush();
    }
    expect(events.some(e => e.code === 'diagnostics_limited')).toBe(true);
    view.update({ messageId: 'm', text: '<text>{missing.deep}</text> 139', streaming: false }); await flush();
    expect(events).toContainEqual(expect.objectContaining({ code: 'expression_failed', streaming: false, level: 'warn', sourceVersion: 140 }));
  });

  it('bounds distinct failure sites inside the Worker before transport', () => {
    const worker = harness.createWorkerHarness();
    worker.createRunner('many', payload(Array.from({ length: 1000 }, () => '<text>{missing.deep}</text>').join('\n')));
    const reports = worker.messages.filter((m: any) => m.kind === 'diagnostic' && m.stage === 'evaluate');
    expect(reports.filter((m: any) => m.phase === 'fallback')).toHaveLength(64);
    expect(reports.filter((m: any) => m.phase === 'limited')).toHaveLength(1);
    expect(reports.at(-1).detail.count).toBe(936);
  });

  it('reports sandbox recovery, resource failure and effect failure without their raw details', async () => {
    const { view, events } = start({ resolveAsset: () => { throw new Error('secret attachment credential'); } });
    view.update({ messageId: 'm', text: '{@body DIL.useEffect(()=>{throw new Error("secret effect")},[])}<image src="https://private.test/secret"/><text>OK</text>' }); await flush();
    harness.instances.at(-1)!.callbacks.onProtocol({ dir: 'frame:diag', kind: 'recovery:decision', detail: { reason: 'secret' } });
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ phase: 'resource', code: 'asset-error' }),
      expect.objectContaining({ phase: 'evaluate', code: 'effect_failed', sourceVersion: 1 }),
      expect.objectContaining({ phase: 'sandbox', code: 'sandbox_recovery', action: 'retry' }),
    ]));
    expect(JSON.stringify(events)).not.toMatch(/secret|private|credential/);
  });

  it('rejects malformed options before mounting', () => {
    for (const options of [{ onDiagnostic: 1 }, { diagnostics: true }, { diagnostics: { streaming: 'yes' } }]) {
      expect(() => mount(document.createElement('div'), options as any)).toThrow();
    }
  });
});
