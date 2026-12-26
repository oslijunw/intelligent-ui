import { afterEach, describe, expect, it, vi } from 'vitest';
import harness from './worker-harness.cjs';
vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount } from '../src/index';
const views: ReturnType<typeof mount>[] = [];
const flush = async () => { await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); });

describe('restoring named state before the first render', () => {
  it('seeds controls without an action, retains future streamed keys and isolates a new message', async () => {
    const host = document.createElement('div'); document.body.append(host);
    const onAction = vi.fn(), onStateChange = vi.fn(), seed = { n: 'saved', future: 9 };
    const view = mount(host, { initialState: seed, onAction, onStateChange }); views.push(view);
    const source = '{@body const [n,setN]=DIL.useState("default")}<input value={n} onChange={setN}/>';
    view.update({ messageId: 'm', text: source, streaming: true }); await flush();
    const root = host.firstElementChild!.shadowRoot!, field = root.querySelector('input')!;
    expect(field.value).toBe('saved'); expect(onAction).not.toHaveBeenCalled();
    expect(view.getState()).toEqual(seed);
    field.focus(); field.value = 'edited'; field.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    view.update({ messageId: 'm', text: source + '{@body const [future]=DIL.useState(0)}<text>{future}</text>', streaming: false }); await flush();
    expect(root.querySelector('input')).toBe(field); expect(root.activeElement).toBe(field);
    expect(view.getState()).toEqual({ n: 'edited', future: 9 }); expect(seed.n).toBe('saved');
    expect(root.textContent).toContain('9'); expect(onAction).not.toHaveBeenCalled();
    view.update({ messageId: 'another', text: source }); await flush();
    expect(root.querySelector('input')!.value).toBe('default');
  });

  it.each([[], null, { n: NaN }, { n: () => 1 }, { text: 'x'.repeat(33000) }])('rejects non-JSON or oversized initial state', initialState => {
    expect(() => mount(document.createElement('div'), { initialState: initialState as any })).toThrow(TypeError);
  });
});
