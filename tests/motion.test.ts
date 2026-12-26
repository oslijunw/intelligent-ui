import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import harness from './worker-harness.cjs';
import { fiveCards, calculator } from './fixtures';
import { MotionController } from '../src/motion';
import type { MotionSetting, GenerationRun } from '../src/motion';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';
import type { Options } from '../src/policy';

const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
let container: HTMLDivElement, views: ReturnType<typeof mount>[], controllers: MotionController[];
let scheduled: Map<number, FrameRequestCallback>, nextFrame: number;
let played: { node: Element; frames: Keyframe[]; options: KeyframeAnimationOptions; cancel: ReturnType<typeof vi.fn>; finish: () => void }[];
let reduced = false;
let mediaListener: (() => void) | undefined;
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
const frame = async () => { const callbacks = [...scheduled.values()]; scheduled.clear(); callbacks.forEach(fn => fn(16)); await flush(); };
const create = (options: Options = {}) => { const view = mount(container, options); views.push(view); return view; };
const shadow = (index = 0) => container.children[index].shadowRoot!;
async function update(view: ReturnType<typeof mount>, text: string, streaming = false, messageId = 'm1') { view.update({ messageId, text, streaming }); await flush(); await frame(); }
const intro = () => played.filter(item => 'opacity' in item.frames[0]);
function adapter() {
  let finish!: () => void, reject!: (reason: unknown) => void;
  const run: GenerationRun = { finished: new Promise<void>((resolve, fail) => { finish = resolve; reject = fail; }), cancel: vi.fn(() => finish()) };
  const generate = vi.fn((node: HTMLElement) => { node.style.opacity = '0'; node.style.filter = 'blur(3px)'; return run; });
  return { generate, run, finish, reject };
}

beforeEach(() => {
  container = document.createElement('div'); document.body.append(container); views = []; controllers = [];
  scheduled = new Map(); nextFrame = 0; played = []; reduced = false; mediaListener = undefined; harness.instances.length = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(fn => { scheduled.set(++nextFrame, fn); return nextFrame; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { scheduled.delete(id); });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ get matches() { return reduced; },
    addEventListener: (_type: string, fn: () => void) => { mediaListener = fn; }, removeEventListener: vi.fn() })));
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function(this: Element) {
    return new DOMRect(0, 0, 320, 80 + (this.textContent?.length ?? 0));
  });
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, writable: true, value: vi.fn(function(this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    const cancel = vi.fn(() => finish());
    played.push({ node: this, frames, options, cancel, finish });
    return { cancel, finished };
  }) });
});
afterEach(() => {
  views.forEach(view => view.destroy()); controllers.forEach(controller => controller.destroy()); container.remove();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (originalAnimate) Object.defineProperty(Element.prototype, 'animate', originalAnimate); else delete (Element.prototype as any).animate;
});

describe('host-controlled one-time motion', () => {
  it('is off by default and in static Markdown/fallback/hidden modes', async () => {
    for (const options of [{}, { motion: false }, { motion: { enabled: false } }, { motion: true, mode: 'fallback' }, { motion: true, mode: 'hidden' }] as Options[]) {
      await update(create(options), fiveCards);
    }
    const markdown = create({ motion: true }); markdown.update({ messageId: 'md', text: 'hello', format: 'markdown' }); await frame();
    expect(played).toHaveLength(0); expect(scheduled.size).toBe(0);
  });

  it('streams five cards once each, preserving typed input and named state', async () => {
    const view = create({ motion: { enabled: true, enter: 'fade-up', duration: 180, stagger: 20 } });
    const ends = [...fiveCards.matchAll(/<\/card>/g)].map(match => match.index! + match[0].length);
    await update(view, fiveCards.slice(0, ends[0]), true);
    const input = shadow().querySelector('input') as HTMLInputElement;
    input.value = 'Alice'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush(); await frame();
    for (const end of ends.slice(1)) await update(view, fiveCards.slice(0, end), true);
    await update(view, fiveCards); await update(view, fiveCards);
    expect(intro()).toHaveLength(5);
    expect(new Set(intro().map(item => item.node)).size).toBe(5);
    expect(intro()[0].options).toMatchObject({ duration: 180, fill: 'none' });
    expect(intro()[0].frames[0]).toMatchObject({ translate: '0 8px' });
    expect(shadow().querySelector('input')).toBe(input); expect(input.value).toBe('Alice');
    expect(view.getState()).toMatchObject({ name: 'Alice' });
  });

  it('does not replay a stable keyed card when a conditional removes and reinserts it', async () => {
    const view = create({ motion: true });
    await update(view, '<card key="stable">first</card>');
    await update(view, '<text>hidden</text>');
    await update(view, '<card key="stable">returned</card>');
    expect(intro()).toHaveLength(1); expect(shadow().textContent).toContain('returned');
  });

  it('changing motion settings never replaces DOM, recompiles the program or resets input state', async () => {
    const view = create(); await update(view, calculator);
    const input = shadow().querySelector('input') as HTMLInputElement;
    input.value = '12'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush(); await frame();
    const sandbox = harness.instances[0] as any, push = vi.spyOn(sandbox, 'setCompiledDil');
    view.configure({ motion: { enabled: true, duration: 250 } }); await frame();
    expect(intro()).toHaveLength(0); expect(push).not.toHaveBeenCalled();
    expect(harness.instances).toHaveLength(1); expect(view.getState()).toMatchObject({ seats: 12 });
    expect(shadow().querySelector('input')).toBe(input);
    view.configure({ motion: false }); await frame(); expect(shadow().querySelector('input')).toBe(input);
  });

  it('coalesces stream updates into one frame and ignores model-authored motion props', async () => {
    const view = create({ motion: { enabled: true, duration: 170, stagger: 30 } });
    await update(view, '<card key="a" motion="evil" duration={999999}>a</card>', true);
    const text = '<card key="a">a</card><card key="b">b</card><card key="c">c</card>';
    view.update({ messageId: 'm1', text, streaming: true }); await flush();
    view.update({ messageId: 'm1', text: text + '\nmore', streaming: true }); await flush();
    expect(scheduled.size).toBe(1); await frame();
    expect(intro()).toHaveLength(3); expect(intro().map(item => item.options.duration)).toEqual([170, 170, 170]);
    expect(intro().slice(1).map(item => item.options.delay)).toEqual([0, 30]);
  });

  it('ordinary prose and literal code receive no entrance animation', async () => {
    const view = create({ motion: true });
    await update(view, '普通回答。`{root}`\n\n```svg\n<svg/>\n```', true);
    await update(view, '普通回答。`{root}`\n\n```svg\n<svg/>\n```\n完成');
    expect(played).toHaveLength(0); expect(shadow().querySelector('pre')!.textContent).toBe('<svg/>');
  });

  it('large result batches cap animation work without delaying or hiding remaining cards', async () => {
    const view = create({ motion: true });
    const text = Array.from({ length: 100 }, (_, index) => `<card key="${index}">card ${index}</card>`).join('');
    await update(view, text);
    expect(intro()).toHaveLength(24);
    expect(shadow().querySelectorAll('[data-d-component=card]')).toHaveLength(100);
    await update(view, text); expect(intro()).toHaveLength(24);
    expect((shadow().querySelectorAll('[data-d-component=card]')[99] as HTMLElement).style.opacity).toBe('');
  });

  it('layout changes animate without rerunning the entrance or changing event handlers', async () => {
    const view = create({ motion: { enabled: true, layout: true } });
    await update(view, '<card key="a">short</card>'); played.forEach(item => item.finish()); await flush();
    const node = shadow().querySelector('[data-d-component=card]');
    await update(view, '<card key="a">a substantially longer streamed result</card>');
    expect(intro()).toHaveLength(1); expect(played.filter(item => 'scale' in item.frames[0])).toHaveLength(1);
    expect(shadow().querySelector('[data-d-component=card]')).toBe(node);
    await update(view, '<card key="a">a substantially longer streamed result</card>');
    expect(played).toHaveLength(2);
  });

  it('reduced-motion preference skips all animation and cancels running effects when changed', async () => {
    reduced = true; const source = adapter(); const view = create({ renderStrategy: 'complete', motion: { enabled: true, generation: source.generate } });
    await update(view, fiveCards); expect(played).toHaveLength(0); expect(source.generate).not.toHaveBeenCalled();
    reduced = false; await update(view, '<card key="new">new</card>'); expect(played).toHaveLength(1);
    reduced = true; mediaListener!(); expect(played[0].cancel).toHaveBeenCalledOnce();
  });

  it('disabling, switching messages and destroying cancel pending frames and owned animations', async () => {
    const view = create({ motion: true }); await update(view, '<card key="a">a</card>');
    view.configure({ motion: false }); expect(played[0].cancel).toHaveBeenCalledOnce();
    view.configure({ motion: true }); await update(view, '<card key="a">a</card>', false, 'm2');
    expect(intro()).toHaveLength(2);
    view.update({ messageId: 'm2', text: '<card key="b">b</card>' }); await flush(); expect(scheduled.size).toBe(1);
    view.destroy(); view.destroy(); expect(scheduled.size).toBe(0); expect(container.childElementCount).toBe(0);
    expect(played[1].cancel).toHaveBeenCalled();
  });

  it('missing or failing Web Animations API always leaves the interface usable', async () => {
    delete (Element.prototype as any).animate;
    const view = create({ motion: true }); await update(view, '<card>a</card>'); expect(shadow().textContent).toContain('a');
    const error = vi.fn(); Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: () => { throw new Error('unavailable'); } });
    const second = create({ motion: true, onError: error }); await update(second, '<card>b</card>');
    expect((shadow(1).querySelector('[data-d-component=card]') as HTMLElement).style.opacity).toBe('');
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ code: 'motion-error' }));
  });

  it('rejects invalid host settings before mounting or changing a live instance', () => {
    for (const motion of [null, [], 'fade', { enabled: 1 }, { duration: NaN }, { duration: 2000 }, { stagger: -1 }, { layout: 'yes' }, { enter: 'execute' }, { generation: 'script' }]) {
      expect(() => create({ motion: motion as MotionSetting })).toThrow();
    }
    expect(container.childElementCount).toBe(0);
    const view = create({ motion: true }); expect(() => view.configure({ motion: { duration: -1 } })).toThrow();
  });
});

describe('optional transitions.dev generation adapter', () => {
  it('a stuck generation adapter is cancelled after five seconds and exposes the real UI', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const source = adapter(), error = vi.fn();
    const body = document.createElement('div'), card = document.createElement('div'); body.append(card); container.append(body);
    const controller = new MotionController(body, { enabled: true, generation: source.generate }, error); controllers.push(controller);
    controller.lifecycle.onMount(card, 'card', 'card'); controller.afterUpdate({ streaming: false, complete: true });
    const callbacks = [...scheduled.values()]; scheduled.clear(); callbacks.forEach(callback => callback(16));
    expect(body.style.opacity).toBe('0'); vi.advanceTimersByTime(5001);
    expect(source.run.cancel).toHaveBeenCalledOnce(); expect(body.style.opacity).toBe('');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('5000ms'));
  });

  it('runs once after a complete result, with no replay from repeated completion or state updates', async () => {
    const source = adapter(); const view = create({ renderStrategy: 'complete', motion: { enabled: true, generation: source.generate } });
    await update(view, calculator.slice(0, 80), true); expect(source.generate).not.toHaveBeenCalled();
    await update(view, calculator); expect(source.generate).toHaveBeenCalledOnce(); expect(played).toHaveLength(0);
    await update(view, calculator); expect(source.generate).toHaveBeenCalledOnce();
    const input = shadow().querySelector('input') as HTMLInputElement;
    input.value = '12'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush(); await frame();
    expect(source.run.cancel).toHaveBeenCalledOnce(); expect(view.getState()).toMatchObject({ seats: 12 });
    expect(shadow().querySelector('.dil-root')!.getAttribute('style')).not.toContain('opacity: 0');
    expect(source.generate).toHaveBeenCalledOnce(); expect(shadow().textContent).toContain('348.00');
  });

  it('progressive streams never hide existing UI behind the full generation effect', async () => {
    const source = adapter(); const view = create({ motion: { enabled: true, generation: source.generate } });
    await update(view, fiveCards.slice(0, fiveCards.indexOf('</card>') + 7), true);
    await update(view, fiveCards); expect(source.generate).not.toHaveBeenCalled(); expect(intro().length).toBeGreaterThan(0);
  });

  it('focus cancels the effect immediately, retaining the exact input and focus', async () => {
    const source = adapter(); const view = create({ renderStrategy: 'complete', motion: { enabled: true, generation: source.generate } });
    await update(view, calculator); const input = shadow().querySelector('input') as HTMLInputElement;
    input.focus(); expect(source.run.cancel).toHaveBeenCalledOnce(); expect(shadow().activeElement).toBe(input);
    expect(shadow().querySelector('input')).toBe(input);
  });

  it('adapter completion restores inline visibility, and destroy cancels only the owned instance', async () => {
    const first = adapter(), second = adapter();
    const a = create({ renderStrategy: 'complete', motion: { enabled: true, generation: first.generate } });
    const b = create({ renderStrategy: 'complete', motion: { enabled: true, generation: second.generate } });
    await update(a, calculator); await update(b, calculator);
    first.finish(); await flush(); expect(shadow(0).querySelector('.dil-root')!.getAttribute('style')).not.toContain('opacity: 0');
    b.destroy(); expect(second.run.cancel).toHaveBeenCalledOnce(); expect(first.run.cancel).not.toHaveBeenCalled();
  });

  it('scrolling or resizing cancels a page-positioned overlay without replay', async () => {
    for (const type of ['scroll', 'resize']) {
      const source = adapter(), view = create({ renderStrategy: 'complete', motion: { enabled: true, generation: source.generate } });
      await update(view, calculator); window.dispatchEvent(new Event(type));
      expect(source.run.cancel).toHaveBeenCalledOnce();
      await update(view, calculator); expect(source.generate).toHaveBeenCalledOnce();
    }
  });

  it('a thrown, invalid or rejected adapter restores content and never retries automatically', async () => {
    const error = vi.fn();
    for (const factory of [(node: HTMLElement) => { node.style.opacity = '0'; throw new Error('broken'); }, (node: HTMLElement) => { node.style.opacity = '0'; return {}; }]) {
      const generate = vi.fn(factory), view = create({ renderStrategy: 'complete', motion: { enabled: true, generation: generate as any }, onError: error });
      await update(view, calculator); await update(view, calculator);
      expect(generate).toHaveBeenCalledOnce(); expect(shadow(container.children.length - 1).querySelector('.dil-root')!.getAttribute('style')).not.toContain('opacity: 0');
    }
    const source = adapter(), view = create({ renderStrategy: 'complete', motion: { enabled: true, generation: source.generate }, onError: error });
    await update(view, calculator); source.reject(new Error('async failure')); await flush();
    expect(source.run.cancel).toHaveBeenCalledOnce(); expect(error).toHaveBeenCalledWith(expect.objectContaining({ code: 'motion-error' }));
  });

  it('interaction before the animation frame prevents generation and enables controls immediately', () => {
    const source = adapter(); const body = document.createElement('div'), card = document.createElement('div'); body.append(card); container.append(body);
    const controller = new MotionController(body, { enabled: true, generation: source.generate }, vi.fn()); controllers.push(controller);
    controller.lifecycle.onMount(card, 'card', 'card'); controller.afterUpdate({ streaming: false, complete: true });
    card.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(scheduled.size).toBe(0); expect(source.generate).not.toHaveBeenCalled(); expect(card.style.opacity).toBe('');
  });
});
