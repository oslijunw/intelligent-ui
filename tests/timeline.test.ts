import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import harness from './worker-harness.cjs';
import { Timeline } from '../src/timeline';
import { compileSource, mount } from '../src/index';

vi.mock('../src/sandbox', async () => {
  const { default: h } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new h.TestSandbox(callbacks) };
});

const scene = `{@body const t = DIL.useTimeline()}
{@body const [n,setN] = DIL.useState(3)}
<svg viewBox="0 0 100 100"><circle cx={t*10} cy={40} r={n}/></svg>
<timeline duration={10} autoplay/>
<button onClick={()=>setN(n+1)}>Add</button>`;
const frames = new Map<number, FrameRequestCallback>();
let root: HTMLElement, view: ReturnType<typeof mount>, id = 0;
const shadow = () => root.firstElementChild!.shadowRoot!;
const button = (index = 0) => shadow().querySelectorAll<HTMLButtonElement>('.iui-timeline button')[index];
const progress = () => shadow().querySelector<HTMLInputElement>('.iui-timeline input')!;
const at = (ms: number) => {
  const batch = Array.from(frames.values());
  frames.clear(); batch.forEach(callback => callback(ms));
};
function seek(seconds: number) {
  progress().value = String(seconds);
  progress().dispatchEvent(new Event('input', { bubbles: true }));
}
async function update(text: string, streaming = false, messageId = 'one') {
  view.update({ text, messageId, streaming });
  await Promise.resolve(); await Promise.resolve();
}
beforeEach(() => {
  root = document.createElement('main'); document.body.append(root);
  harness.instances.length = 0;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frames.set(++id, fn); return id; });
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key));
});
afterEach(() => {
  view?.destroy(); root.remove(); frames.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

it('waits for stream completion, patches SVG in place and keeps playback out of named state and actions', async () => {
  const onStateChange = vi.fn(), onAction = vi.fn(), onError = vi.fn();
  view = mount(root, { onStateChange, onAction, onError, appBlocks: false, motion: false });
  await update(scene, true);
  expect(button().disabled).toBe(true);
  expect(frames.size).toBe(0);
  await update(scene);
  const circle = shadow().querySelector('circle')!;
  const reports = onStateChange.mock.calls.length;
  at(0); at(500);
  expect(circle.getAttribute('cx')).toBe('5');
  button().click(); expect(frames.size).toBe(0);
  seek(8); expect(circle.getAttribute('cx')).toBe('80');
  button(2).click(); button().click(); at(1000); at(2000);
  expect(circle.getAttribute('cx')).toBe('95');
  at(2500); expect(frames.size).toBe(0);
  expect(circle.getAttribute('cx')).toBe('100');
  button(1).click(); expect(circle.getAttribute('cx')).toBe('0');
  expect(onStateChange).toHaveBeenCalledTimes(reports);
  expect(onAction).not.toHaveBeenCalled();
  shadow().querySelector<HTMLButtonElement>('button[data-d-component="button"]')!.click();
  expect(view.getState()).toEqual({n: 4});
  expect(circle.getAttribute('r')).toBe('4');
  expect(onError).not.toHaveBeenCalled();
  await update('<text>done</text>', false, 'two');
  expect(frames.size).toBe(0);
});

it('allows only one outstanding frame, coalesces seeks, caps fps and stops on failure', () => {
  const send = vi.fn(), timeline = new Timeline(root, send);
  const widget = timeline.create();
  widget.update({ duration: 2, autoplay: true, loop: true, fps: 500 });
  timeline.setReady(true);
  at(0); at(30); expect(send).not.toHaveBeenCalled();
  at(40); at(100); at(2250);
  expect(send).toHaveBeenCalledTimes(1);
  timeline.painted();
  expect(send).toHaveBeenLastCalledWith(0.25);
  timeline.fail(); expect(frames.size).toBe(0);
  widget.destroy?.();
});

it('respects reduced motion, background tabs, offscreen suspension and manual pause', async () => {
  let observe!: (entries: {isIntersecting:boolean}[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(fn: typeof observe) { observe = fn; }
    observe() {}
    disconnect = disconnect;
  });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  view = mount(root);
  await update(scene);
  const visible = (isIntersecting: boolean) => observe([{isIntersecting}]);
  visible(true); expect(frames.size).toBe(0);
  button().click(); at(0); at(1000);
  visible(false); expect(frames.size).toBe(0);
  visible(true); at(6000); at(7000);
  expect(progress().value).toBe('2');
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(frames.size).toBe(0);
  hidden.mockReturnValue(false); document.dispatchEvent(new Event('visibilitychange'));
  expect(frames.size).toBe(1);
  button().click(); visible(false); visible(true); expect(frames.size).toBe(0);
  view.destroy(); expect(disconnect).toHaveBeenCalledOnce();
});

it('does not execute event actions, effects or state setters on frame evaluation', async () => {
  const onAction = vi.fn(), onStateChange = vi.fn();
  view = mount(root, { onAction, onStateChange });
  await update(scene.replace('<svg', `{@body if(t>0){setN(99);GenUI.issueNewTurn("oops")}}
{@body DIL.useEffect(()=>{if(t>0)setN(88)},[t])}
<svg`));
  onStateChange.mockClear();
  seek(4); await Promise.resolve(); await Promise.resolve();
  expect(shadow().querySelector('circle')!.getAttribute('cx')).toBe('40');
  expect(view.getState()).toEqual({n: 3});
  expect(onStateChange).not.toHaveBeenCalled(); expect(onAction).not.toHaveBeenCalled();
});

it.each([['examples', '车流恢复'], ['examples/en', 'Flow restored']])(
  'renders a backward wave in %s and dissipates it at lower density', async (directory, restored) => {
  const text = readFileSync(directory + '/phantom-traffic.dil', 'utf8');
  expect(compileSource(text)).toMatchObject({ diagnostics: [], appBlocks: [] });
  const onError = vi.fn();
  view = mount(root, { appBlocks: false, motion: false, onError });
  await update(text);
  const vehicles = () => Array.from(shadow().querySelectorAll('g[transform$=" 93)"]'));
  const positions = () => vehicles().map(g => Number(g.getAttribute('transform')!.slice(10).split(' ')[0]));
  const slow = () => vehicles().flatMap((g, i) => g.querySelector('rect[opacity="0.38"]') ? [positions()[i]] : []);
  expect(vehicles()).toHaveLength(22);
  expect(slow()).toHaveLength(0);
  seek(5); expect(slow()).toHaveLength(1);
  seek(15); const before = slow(), start = positions();
  seek(20); const after = slow();
  expect(before.length).toBeGreaterThan(1); expect(after.length).toBeGreaterThan(1);
  expect(Math.max(...after)).toBeLessThan(Math.min(...before));
  // The tracked car does not cross the periodic boundary over this interval.
  expect(positions()[14]).toBeGreaterThan(start[14]);
  expect(shadow().textContent).toContain('+8.6 m/s');
  expect(shadow().textContent).toContain('-6.7 m/s');
  const wavePath = shadow().querySelector('path[stroke="#d3442d"]')!.getAttribute('d')!;
  expect(wavePath.trim()).toMatch(/^M[0-9.]+ [0-9.]+ L/);
  expect(wavePath).not.toMatch(/NaN|Infinity/);
  seek(15); expect(positions()).toEqual(start);
  seek(20);
  const count = shadow().querySelector<HTMLInputElement>('[data-d-component="slider"] input')!;
  count.value = '12'; count.dispatchEvent(new Event('input', { bubbles: true }));
  expect(vehicles()).toHaveLength(12); expect(slow()).toHaveLength(0);
  expect(shadow().textContent).toContain(restored);
  expect(onError).not.toHaveBeenCalled();
});

it('limits a message to one clock, respects policy and cleans up while playing', async () => {
  view = mount(root, {componentPolicy: {Timeline: 'hide'}});
  await update(scene + '<timeline duration={2} autoplay/>');
  expect(frames.size).toBe(0);
  view.configure({ componentPolicy: {} });
  expect(shadow().querySelectorAll('.iui-timeline input')).toHaveLength(1);
  expect(frames.size).toBe(1);
  at(0); at(500);
  expect(progress().value).toBe('0.5');
  view.configure({ componentPolicy: {timeline: 'hide'} });
  expect(frames.size).toBe(0);
  view.configure({ componentPolicy: {} });
  expect(progress().value).toBe('0.5');
  view.destroy();
  expect(frames.size).toBe(0);
});

it('retains the last good frame, pauses on failure and permits a safe seek', async () => {
  const onError = vi.fn();
  view = mount(root, {onError});
  await update(scene.replace('<svg', `{@body const guarded = DIL.useMemo(()=>{if(t>2)throw Error("bad frame");return t},[t])}
<svg`));
  at(0); at(1000); at(3000);
  expect(frames.size).toBe(0);
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({code: 'sandbox-error', message: 'bad frame'}));
  expect(progress().value).toBe('1');
  expect(shadow().querySelector('circle')!.getAttribute('cx')).toBe('10');
  seek(2);
  expect(shadow().querySelector('circle')!.getAttribute('cx')).toBe('20');
});
