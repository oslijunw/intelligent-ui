import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import harness from './worker-harness.cjs';

vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { compileSource, mount } from '../src/index';

const entries: { id: string; title: string }[] = JSON.parse(readFileSync('examples/index.json', 'utf8'));
const controls: Record<string, string> = {
  'phantom-traffic': '[data-d-component="slider"] input',
  waves: '揭晓答案', microgrid: '阴天保供', delivery: 'input[type=checkbox]', factory: '推进一轮',
  transit: '保存 A', arm: '首个异常', metro: '展开联动检查', district: '＋ 层',
};
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const views: ReturnType<typeof mount>[] = [];
afterEach(() => {
  views.splice(0).forEach(view => view.destroy());
  document.body.replaceChildren();
});

it.each(entries)('streams, runs and restores $id without AppBlock', async ({ id }) => {
  const text = readFileSync('examples/' + id + '.dil', 'utf8');
  const compiled = compileSource(text);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.appBlocks).toEqual([]);
  const host = document.body.appendChild(document.createElement('div'));
  const onError = vi.fn();
  const view = mount(host, { onError });
  views.push(view);
  for (const ratio of [0.25, 0.6, 0.85]) {
    view.update({ messageId: id, text: text.slice(0, Math.floor(text.length * ratio)), streaming: true });
    await flush();
  }
  view.update({ messageId: id, text, streaming: false });
  await flush();
  const root = () => host.firstElementChild!.shadowRoot!.querySelector('.dil-root')!;
  expect(root().querySelector('svg')).toBeTruthy();
  const initial = view.getState();
  const control = controls[id] ?? '[data-d-component="slider"] input';
  const action = control.includes('input') ? root().querySelector<HTMLInputElement>(control) :
    [...root().querySelectorAll('button')].find(button => button.textContent?.includes(control));
  expect(action).toBeTruthy();
  if (action instanceof HTMLInputElement && action.type === 'range') {
    action.value = action.value === action.min ? action.max : action.min;
    action.dispatchEvent(new Event('input', {bubbles:true}));
  } else action!.click();
  await flush();
  const state = view.getState();
  expect(state).not.toEqual(initial);
  const output = root().textContent;
  view.destroy();
  const restored = mount(host, { initialState: state, onError });
  views.push(restored);
  restored.update({ messageId: id, text, streaming: false });
  await flush();
  expect(restored.getState()).toEqual(state);
  expect(root().textContent).toBe(output);
  expect(onError).not.toHaveBeenCalled();
});
