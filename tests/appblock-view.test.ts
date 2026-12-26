import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { TextEncoder } from 'node:util';
import harness from './worker-harness.cjs';
vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';
import { readAppBlockAsset } from '../src/resources';
import { validateOptions } from '../src/policy';

class Port { onmessage: ((event: any) => any) | null = null; start = vi.fn(); close = vi.fn(); postMessage = vi.fn(); }
const channels: Channel[] = [];
class Channel { port1 = new Port(); port2 = new Port(); constructor() { channels.push(this); } }
const views: ReturnType<typeof mount>[] = [];
const flush = async () => { await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); };
const app = '<AppBlock title="Lab" app_block_id="lab"><button>Play</button><script>window.local=1</script></AppBlock>';
function start(options = {}) {
  const container = document.createElement('div'); document.body.append(container);
  const view = mount(container, options); views.push(view);
  return { view, root: container.firstElementChild!.shadowRoot! };
}
beforeEach(() => { vi.stubGlobal('MessageChannel', Channel); channels.length = 0; });
afterEach(() => { views.splice(0).forEach(v => v.destroy()); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('waits for complete blocks, preserves the live frame on prose append, and tears it down on revision/message change', async () => {
  const { view, root } = start();
  view.update({ messageId: 'm', text: app.slice(0, -1), streaming: true }); await flush();
  expect(root.querySelector('iframe')).toBeNull(); expect(root.textContent).toContain('正在生成');
  view.update({ messageId: 'm', text: app, streaming: true }); await flush();
  const frame = root.querySelector('iframe')!, port = channels[0].port1;
  expect(root.querySelector('.iui-appblock-title')).toBeNull();
  expect(root.querySelector('.iui-appblock')?.getAttribute('aria-label')).toBe('Lab');
  expect(frame.getAttribute('title')).toBe('Lab');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts'); expect(frame.srcdoc).toContain('window.local=1');
  expect(document.querySelector('button')).toBeNull();
  view.update({ messageId: 'm', text: app + '\nMore', streaming: false }); await flush();
  expect(root.querySelector('iframe')).toBe(frame); expect(channels).toHaveLength(1);
  view.update({ messageId: 'm', text: app.replace('Play', 'Pause').slice(0, -1), streaming: true }); await flush();
  expect(root.querySelector('iframe')).toBe(frame);
  view.update({ messageId: 'm', text: app.replace('Play', 'Pause'), streaming: false }); await flush();
  expect(root.querySelector('iframe')).not.toBe(frame); expect(port.close).toHaveBeenCalledOnce();
  const second = channels[1].port1;
  view.update({ messageId: 'other', text: '<text>Other</text>' }); await flush();
  expect(root.querySelector('iframe')).toBeNull(); expect(second.close).toHaveBeenCalledOnce();
});

it('passes scoped continuation state to the existing host action hook and aborts it on destruction', async () => {
  const onAction = vi.fn(), { view } = start({ onAction });
  view.update({ messageId: 'm', text: '{@body const n = 3}\n' + app }); await flush();
  const port = channels[0].port1, receive = port.onmessage!;
  await receive({ data: { type: 'continue', id: 1, value: { text: 'Continue', state: { tempo: 120 } } } });
  expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ type: 'continue_conversation', messageId: 'm',
    params: { text: 'Continue' }, state: expect.objectContaining({ _appBlocks: { lab: { tempo: 120 } } }) }));
  const signal = onAction.mock.calls[0][0].signal;
  view.destroy(); expect(signal.aborted).toBe(true);
  await receive({ data: { type: 'continue', id: 2, value: { text: 'Late' } } }); expect(onAction).toHaveBeenCalledOnce();
});

it('updates theme without replacing the frame and isolates a runtime error', async () => {
  const computed = window.getComputedStyle.bind(window);
  // jsdom caches computed styles inside shadow roots; keep the token read live in this fixture.
  vi.spyOn(window, 'getComputedStyle').mockImplementation(node => node.classList.contains('dil-root') ? (node as HTMLElement).style : computed(node));
  const onError = vi.fn(), { view, root } = start({ onError });
  view.update({ messageId: 'm', text: app + '<text>Native survives</text>' }); await flush();
  const frame = root.querySelector('iframe'), port = channels[0].port1;
  root.querySelector<HTMLElement>('.dil-root')!.style.setProperty('--dil-text', 'red'); await flush();
  expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'theme', value: expect.objectContaining({ '--viz-text': 'red' }) }));
  const nativeRoot = root.querySelector<HTMLElement>('.dil-root')!;
  nativeRoot.style.setProperty('--dil-accent', '#262626');
  nativeRoot.style.setProperty('--iui-appblock-accent', '#9d684a'); await flush();
  expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'theme', value: expect.objectContaining({ '--viz-accent': '#9d684a' }) }));
  expect(nativeRoot.style.getPropertyValue('--dil-accent')).toBe('#262626');
  expect(root.querySelector('iframe')).toBe(frame);
  await port.onmessage!({ data: { type: 'error', message: 'broken app' } });
  expect(root.querySelector('iframe')).toBe(frame); expect(root.textContent).toContain('Native survives');
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'appblock-error' }));
});

it.each([{ appBlocks: false }, { componentPolicy: { AppBlock: 'hide' as const } }, { componentPolicy: { appblock: 'hide' as const } }, { componentPolicy: { APPBLOCK: 'fallback' as const } }, { componentPolicy: { AppBlock: 'fallback' as const } }, { mode: 'fallback' as const }, { mode: 'hidden' as const }])('respects disabled/static policies %j', async options => {
  const { view, root } = start(options); view.update({ messageId: 'm', text: app + '\nReadable' }); await flush();
  expect(root.querySelector('iframe')).toBeNull(); expect(channels).toHaveLength(0); expect(root.textContent).not.toContain('window.local');
});

it('keeps the AppBlock frame when only the outer tag casing changes', async () => {
  const { view, root } = start();
  view.update({ messageId: 'case', text: app.replace('<AppBlock', '<APPBlock').replace('</AppBlock>', '</appblock>') }); await flush();
  const frame = root.querySelector('iframe');
  expect(frame).not.toBeNull();
  expect(frame!.srcdoc).toContain('window.local=1');
  view.update({ messageId: 'case', text: app }); await flush();
  expect(root.querySelector('iframe')).toBe(frame);
  expect(channels).toHaveLength(1);
});

it('isolates invalid, duplicate, unfinished and excessive blocks, including repeated native loops', async () => {
  const { view, root } = start({ appBlocks: { maxBlocks: 1 } });
  view.update({ messageId: 'm', text: app + app + '<AppBlock/>' }); await flush();
  expect(root.querySelectorAll('iframe')).toHaveLength(1); expect(root.textContent).toContain('超过限制');
  view.update({ messageId: 'new', text: '<AppBlock title="unfinished">raw' }); await flush();
  expect(root.querySelector('iframe')).toBeNull(); expect(root.textContent).toContain('未完成');
  view.update({ messageId: 'loop', text: '{#each [1,2,3] as n}<column key={n}>' + app + '</column>{/each}' }); await flush();
  expect(root.querySelectorAll('iframe')).toHaveLength(1);
  expect(() => validateOptions({ appBlocks: { maxBlocks: 0 } })).toThrow();
});

it('reads only attachment media bytes with bounded size, no redirects and correct credentials', async () => {
  const release = vi.fn(), resolver = vi.fn(() => ({ url: 'https://host.test/api/media', release }));
  const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'audio/wav' } }));
  vi.stubGlobal('fetch', fetcher); const signal = new AbortController().signal;
  const result = await readAppBlockAsset('attachment://att_sound', 'audio', signal, 'https://host.test/chat', 4, resolver);
  expect(new Uint8Array(result.bytes)).toEqual(new Uint8Array([1, 2, 3])); expect(release).toHaveBeenCalledOnce();
  expect(fetcher).toHaveBeenCalledWith('https://host.test/api/media', { signal, redirect: 'error', credentials: 'same-origin' });
  await expect(readAppBlockAsset('https://host.test/private', 'audio', signal, 'https://host.test', 4, resolver)).rejects.toThrow('attachments');
  expect(fetcher).toHaveBeenCalledOnce();
  await expect(readAppBlockAsset('attachment://att_sound', 'audio', signal, 'https://host.test', 2, resolver)).rejects.toThrow('budget');
  await expect(readAppBlockAsset('attachment://att_sound', 'image', signal, 'https://host.test', 4, resolver)).rejects.toThrow('MIME');
  expect(release).toHaveBeenCalledTimes(3);
  const abort = new AbortController(); abort.abort();
  await expect(readAppBlockAsset('attachment://att_sound', 'audio', abort.signal, 'https://host.test', 4, resolver)).rejects.toThrow();
  await readAppBlockAsset('attachment://att_sound', 'audio', signal, 'https://other.test', 4, resolver);
  expect(fetcher.mock.calls.at(-1)).toEqual(['https://host.test/api/media', { signal, redirect: 'error', credentials: 'omit' }]);
});

it('enables AppBlock downloads only through a boolean host setting', async () => {
  const { view, root } = start({ appBlocks: { allowDownloads: true, maxBlocks: 1 } });
  view.update({ messageId: 'downloads', text: app }); await flush();
  const frame = root.querySelector('iframe')!;
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-downloads');
  expect(frame.srcdoc).toContain('frame-src \'none\'');
  expect(() => validateOptions({ appBlocks: { allowDownloads: 'true' as any } })).toThrow('boolean');
});

it('the shipped main SDK renders an AppBlock and runs its packaged code in a separate DOM realm', async () => {
  const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8'));
  const bundle = readFileSync('dist/' + manifest.files['intelligent-ui.js'].file, 'utf8');
  const scope: any = { document, window, console, setTimeout, clearTimeout, URL, AbortController, structuredClone, crypto, TextEncoder, MessageChannel: Channel };
  runInNewContext(bundle, scope);
  const container = document.createElement('div'); document.body.append(container);
  const view = scope.IntelligentUI.mount(container, { appBlocks: { allowDownloads: true } }); views.push(view);
  const source = app.replace('window.local=1', "document.querySelector('button').onclick=()=>{new AudioContext().resume()}")
    .replace('<AppBlock', '<APPBlock').replace('</AppBlock>', '</appblock>');
  view.update({ messageId: 'bundle', text: source });
  const root = container.firstElementChild!.shadowRoot!, runner = root.querySelector<HTMLIFrameElement>('[data-dil-sandbox]')!;
  const send = (data: any) => window.dispatchEvent(new MessageEvent('message', { source: runner.contentWindow,
    data: { __dilFrame: true, protocolVersion: 1, ...data } }));
  send({ kind: 'ready' }); await flush();
  const compiled = scope.IntelligentUI.compileSource(source), worker = harness.createWorkerHarness();
  worker.createRunner('bundle', { compiledDil: compiled.code, constants: compiled.constants, appData: compiled.appData });
  send({ kind: 'snapshot', tree: worker.latest.tree });
  const frame = root.querySelector<HTMLIFrameElement>('.iui-appblock iframe')!;
  expect(frame).not.toBeNull(); expect(frame.srcdoc).toContain('connect-src blob:;');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-downloads');
  const token = /nonce="([a-f0-9]+)"/.exec(frame.srcdoc)![1];
  const { JSDOM } = createRequire(import.meta.url)('jsdom'); const resume = vi.fn(), close = vi.fn(async () => {});
  const dom = new JSDOM(frame.srcdoc, { runScripts: 'dangerously', beforeParse(win: any) {
    win.ResizeObserver = class { observe() {} disconnect() {} };
    win.AudioContext = class { resume = resume; close = close; };
  } });
  const port = new Port();
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', { source: dom.window.parent,
    data: { type: 'open-intelligent-ui:init', token }, ports: [port] }));
  expect(resume).not.toHaveBeenCalled(); dom.window.document.querySelector('button').click(); expect(resume).toHaveBeenCalledOnce();
  expect(document.querySelector('button')).toBeNull();
  dom.window.dispatchEvent(new dom.window.Event('pagehide')); expect(close).toHaveBeenCalledOnce(); dom.window.close();
});

it('shares a reactive DIL value in both directions and across multiple AppBlocks without model calls or frame replacement', async () => {
  const onAction = vi.fn(), { view, root } = start({ onAction });
  const source = `{@body const [tempo,setTempo] = DIL.useState(120)}
<input type="number" value={tempo} onChange={setTempo}/><text>Tempo **{tempo}**; double {tempo*2}</text>
<AppBlock title="Controller" app_block_id="controller" data={{min:60,max:200}} value={tempo} onChange={setTempo}><button>Change</button></AppBlock>
<AppBlock title="Mirror" app_block_id="mirror" value={tempo}><p>Mirror</p></AppBlock>`;
  view.update({ messageId: 'bound', text: source, streaming: true }); await flush();
  const frames = [...root.querySelectorAll('iframe')], ports = channels.map(c => c.port1);
  expect(frames).toHaveLength(2); expect(frames[0].srcdoc).toContain('"input":{"data":{"min":60,"max":200},"value":120}');
  const input = root.querySelector('input')!; input.value = '130'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush();
  for (const port of ports) expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'input', value: expect.objectContaining({ value: 130 }) }));
  await ports[0].onmessage!({ data: { type: 'change', id: 1, value: 150 } }); await flush();
  expect(input.value).toBe('150'); expect(root.querySelector('strong')!.textContent).toBe('150');
  expect(root.textContent).toContain('double 300'); expect(view.getState()).toMatchObject({ tempo: 150 });
  expect(ports[1].postMessage).toHaveBeenLastCalledWith({ type: 'input', value: { data: null, value: 150 } });
  view.update({ messageId: 'bound', text: source + '\nMore', streaming: false }); await flush();
  expect([...root.querySelectorAll('iframe')]).toEqual(frames); expect(root.querySelector('input')).toBe(input);
  expect(onAction).not.toHaveBeenCalled();
  const calls = ports[0].postMessage.mock.calls.length;
  await ports[0].onmessage!({ data: { type: 'change', id: 2, value: 150 } }); await flush();
  expect(ports[0].postMessage.mock.calls.length).toBe(calls + 1); // acknowledgement only; no echo update
});

it('routes structured object/array values through the DIL setter to native controls and computed content', async () => {
  const { view, root } = start();
  const source = `{@body const [plan,setPlan] = DIL.useState({people:12,activities:["beach"]})}
<text>{plan.people} people; {plan.activities.join(",")}; cost **¥{plan.people*150}**</text>
<checkbox checked={plan.activities.includes("music")} onChange={checked=>setPlan({...plan,activities:checked?["music"]:[]})}/>
<AppBlock title="Plan" app_block_id="plan" data={{options:["beach","music"]}} value={plan} onChange={setPlan}><p>Plan selector</p></AppBlock>`;
  view.update({ messageId: 'structured', text: source }); await flush();
  const frame = root.querySelector('iframe'), port = channels[0].port1;
  await port.onmessage!({ data: { type: 'change', id: 1, value: { people: 8, activities: ['music'] } } }); await flush();
  expect(root.textContent).toContain('8 people; music; cost ¥1200');
  const checkbox = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(checkbox.checked).toBe(true);
  checkbox.checked = false; checkbox.dispatchEvent(new Event('change', { bubbles: true })); await flush();
  expect(view.getState()).toMatchObject({ plan: { people: 8, activities: [] } });
  expect(port.postMessage).toHaveBeenLastCalledWith({ type: 'input', value: { data: { options: ['beach', 'music'] }, value: { people: 8, activities: [] } } });
  expect(root.querySelector('iframe')).toBe(frame);
});

it('shows generation status before a block closes after native if/each constructs, then mounts it without losing native state', async () => {
  const onError = vi.fn(), { view, root } = start({ onError });
  const before = `{@body const [n,setN] = DIL.useState(3)}
<input type="number" value={n} onChange={setN}/>
{#if n>0}<text>Ready</text>{/if}{#each [1,2] as item}<text>{item}</text>{/each}\n`;
  view.update({ messageId: 'stream-after-controls', text: before + app.slice(0, -11), streaming: true }); await flush();
  expect(root.textContent).toContain('正在生成交互内容'); expect(root.textContent).not.toContain('源码不可用');
  expect(root.querySelector('.iui-appblock iframe')).toBeNull();
  const input = root.querySelector('input')!; input.value = '7'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush();
  view.update({ messageId: 'stream-after-controls', text: before + app + '\nAfter', streaming: false }); await flush();
  expect(root.querySelector('.iui-appblock iframe')).not.toBeNull(); expect(root.querySelector('input')).toBe(input);
  expect(input.value).toBe('7'); expect(onError).not.toHaveBeenCalled();
});

it('keeps a running iframe connected while a preceding list repeatedly shrinks and expands', async () => {
  const { view, root } = start();
  const source = `{@body const [filter,setFilter] = DIL.useState("all")}
<select value={filter} onChange={setFilter} options={[{label:"All",value:"all"},{label:"One",value:"one"},{label:"Empty",value:"empty"}]}/>
{#each [1,2,3,4].filter(n=>filter==="all"||(filter==="one"&&n===1)) as n}<text key={n}>Item {n}</text>{/each}
${app}`;
  view.update({ messageId: 'filter', text: source }); await flush();
  const frame = root.querySelector('iframe')!, section = root.querySelector('.iui-appblock')!, select = root.querySelector('select')!;
  const original = Element.prototype.insertBefore, moves: Node[] = [];
  vi.spyOn(Element.prototype, 'insertBefore').mockImplementation(function<T extends Node>(this: Element, node: T, before: Node | null): T {
    const candidate = node as unknown as Element;
    if (candidate === section || candidate.contains?.(section)) moves.push(node);
    return original.call(this, node, before) as T;
  });
  for (const value of ['one', 'empty', 'all', 'empty', 'one', 'all']) {
    select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); await flush();
    expect(root.querySelector('iframe')).toBe(frame); expect(root.querySelector('.iui-appblock')).toBe(section);
  }
  expect(moves).toEqual([]); expect(channels).toHaveLength(1); expect(channels[0].port1.close).not.toHaveBeenCalled();
});

it('uses a state-preserving move when an already connected app actually changes order', async () => {
  const { view, root } = start();
  const move = vi.fn(function(this: Element, node: Node, before: Node | null) { this.insertBefore(node, before); });
  Object.defineProperty(Element.prototype, 'moveBefore', { configurable: true, value: move });
  try {
    view.update({ messageId: 'move', text: app + '<text key="other">Other</text>' }); await flush();
    const frame = root.querySelector('iframe');
    view.update({ messageId: 'move', text: '<text key="other">Other</text>' + app }); await flush();
    view.update({ messageId: 'move', text: app + '<text key="other">Other</text>' }); await flush();
    expect(move).toHaveBeenCalled(); expect(root.querySelector('iframe')).toBe(frame); expect(channels).toHaveLength(1);
  } finally { delete (Element.prototype as any).moveBefore; }
});
