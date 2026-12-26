import { afterEach, describe, expect, it, vi } from 'vitest';
import harness from './worker-harness.cjs';
vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { mount, appManifests } from '../src/index';
import { validateOptions } from '../src/policy';
import type { AppContext, AppDefinition, AppInstance } from '../src/apps';
import { compileSource } from '../src/compiler';
import { defineHost, mount as mountTree } from '../vendor/dil/renderer/index.js';

const flush = async () => { await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
let view: ReturnType<typeof mount> | undefined;
afterEach(() => { view?.destroy(); view = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); });
const start = (apps: Record<string, AppDefinition>, extra = {}) => {
  const container = document.createElement('div'); document.body.append(container);
  view = mount(container, { apps, ...extra });
  return container.firstElementChild!.shadowRoot!;
};
const source = `{@body const [choice,setChoice] = DIL.useState("a")}
<column><app key="widget" name="picker" version={1} data={{items:["a","b"]}} value={choice} onChange={setChoice}/>
<text>Selected: {choice}</text><button onClick={()=>GenUI.issueNewTurn("Continue")}>Continue</button></column>`;
const inputSchema = { type: 'object', properties: { data: { type: 'object' }, value: { type: 'string' } } };

describe('registered host apps', () => {
  it('resolves host tags of either casing while preserving the resolution gate', () => {
    const factory = () => ({ node: document.createElement('aside'), update() {} });
    defineHost('CaseReceipt', factory);
    defineHost('case-receipt', factory);
    expect(() => defineHost('casereceipt', factory)).toThrow('Duplicate component names');
    expect(() => defineHost('CARD', factory)).toThrow('Duplicate component names');
    for (const tag of ['CaseReceipt', 'casereceipt', 'CASERECEIPT', 'CASE-RECEIPT']) {
      const result = compileSource(`<${tag}>回执</${tag.toLowerCase()}>`), worker = harness.createWorkerHarness();
      worker.createRunner('host-case', { compiledDil: result.code, constants: result.constants, appData: result.appData });
      const container = document.createElement('div');
      const tree = mountTree(container, worker.latest.tree, { appData: result.appData });
      expect(container.querySelector('aside')?.textContent).toBe('回执'); tree.destroy();
      const unresolved = mountTree(container, worker.latest.tree);
      expect(container.querySelector('aside')).toBeNull(); unresolved.destroy();
    }
  });

  it('accepts uppercase APP while keeping the registered app identifier exact', async () => {
    const create = vi.fn(() => ({ node: document.createElement('aside'), update() {}, destroy() {} }));
    const error = vi.fn();
    const root = start({ picker: { version: 1, description: 'Picker', validate: () => true, create } }, { onError: error });
    view!.update({ messageId: 'app-case', text: '<APP name="picker"/>' }); await flush();
    const node = root.querySelector('aside'); expect(node).not.toBeNull();
    view!.update({ messageId: 'app-case', text: '<app name="picker"/>' }); await flush();
    expect(root.querySelector('aside')).toBe(node); expect(create).toHaveBeenCalledOnce();
    view!.update({ messageId: 'app-case', text: '<App name="PICKER"/>' }); await flush();
    expect(root.textContent).toContain('应用不可用');
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ code: 'app-unavailable' }));
  });

  it('rejects case-colliding renderer and policy names instead of choosing an arbitrary entry', () => {
    const factory = () => ({ node: document.createElement('div'), update() {} });
    expect(() => validateOptions({ renderers: { Card: factory, card: factory } })).toThrow('Duplicate component names');
    expect(() => validateOptions({ renderers: { OrderView: factory, orderview: factory } })).toThrow('Duplicate component names');
    expect(() => validateOptions({ componentPolicy: { AppBlock: 'hide', APPBLOCK: 'allow' } })).toThrow('Duplicate component names');
  });

  it('enforces the JSON byte budget for multibyte input before creating an app', async () => {
    const create = vi.fn(), error = vi.fn();
    const root = start({ picker: { version: 1, description: 'Picker', validate: () => true, create } }, { onError: error });
    view!.update({ messageId: 'm', text: `<app name="picker" data="${'中'.repeat(22000)}"/>` }); await flush();
    expect(create).not.toHaveBeenCalled(); expect(root.textContent).toContain('应用暂时无法显示');
    expect(error.mock.calls[0][0].message).toContain('64 KiB');
  });

  it('scopes app resource requests and leases to its lifetime, with idempotent early release', async () => {
    let context!: AppContext, finish!: (asset: any) => void, requestSignal!: AbortSignal;
    const release = vi.fn(), destroyed = vi.fn();
    start({ picker: { version: 1, description: 'Resource owner', validate: () => true,
      create(ctx) { context = ctx; return { node: document.createElement('div'), update() {}, destroy: destroyed }; } } }, {
      resolveAsset: (ref: string, options: any) => {
        if (ref === 'late') { requestSignal = options.signal; return new Promise(resolve => { finish = resolve; }); }
        return { url: 'https://media.test/asset', release };
      },
    });
    view!.update({ messageId: 'm', text: '<app name="picker"/>' }); await flush();
    const signal = new AbortController().signal;
    const first = await context.resolveAsset('first', { kind: 'image', signal });
    await context.resolveAsset('second', { kind: 'image', signal });
    first.release!(); first.release!(); expect(release).toHaveBeenCalledTimes(1);
    const late = context.resolveAsset('late', { kind: 'image', signal });
    const rejected = expect(late).rejects.toMatchObject({ name: 'AbortError' });
    view!.destroy(); expect(requestSignal.aborted).toBe(true); expect(release).toHaveBeenCalledTimes(2);
    finish({ url: 'https://media.test/late', release }); await rejected;
    expect(release).toHaveBeenCalledTimes(3); expect(destroyed).toHaveBeenCalledOnce();
  });

  it('updates local selection through the real Worker, preserves the instance, and includes state in continuation', async () => {
    const destroyed = vi.fn(), updated = vi.fn(), action = vi.fn();
    let context!: AppContext;
    const create = vi.fn((ctx: AppContext): AppInstance => {
      context = ctx; const node = ctx.document.createElement('button'); node.textContent = 'Pick B';
      node.addEventListener('click', () => ctx.emit('b'));
      ctx.emit('initialization must not issue actions');
      return { node, update: updated, destroy: destroyed };
    });
    const apps = { picker: { version: 1, description: 'Select a supplied item.', inputSchema, validate: (x: any) => Array.isArray(x.data?.items) && typeof x.value === 'string', create } };
    expect(appManifests(apps)).toEqual([{ name: 'picker', version: 1, description: apps.picker.description, inputSchema }]);
    const root = start(apps, { onAction: action });
    view!.update({ messageId: 'm', text: source, streaming: true }); await flush();
    const node = root.querySelector('.iui-app button')!;
    node.dispatchEvent(new MouseEvent('click', { bubbles: true })); await flush();
    expect(view!.getState()).toMatchObject({ choice: 'b' }); expect(root.textContent).toContain('Selected: b');
    expect(updated).toHaveBeenLastCalledWith({ data: { items: ['a', 'b'] }, value: 'b' });
    expect(action).not.toHaveBeenCalled();
    view!.update({ messageId: 'm', text: source + '\nMore prose', streaming: false }); await flush();
    expect(root.querySelector('.iui-app button')).toBe(node); expect(create).toHaveBeenCalledOnce();
    const buttons = root.querySelectorAll('button'); (buttons[buttons.length - 1] as HTMLButtonElement).click(); await flush();
    expect(action.mock.calls[0][0].state).toMatchObject({ choice: 'b' });
    view!.destroy(); expect(destroyed).toHaveBeenCalledOnce(); expect(context.signal.aborted).toBe(true);
    context.emit('late'); expect(action).toHaveBeenCalledOnce();
  });

  it('uses the newest input after async creation and destroys abandoned async instances', async () => {
    const contexts: AppContext[] = [], pending: ((value: AppInstance) => void)[] = [];
    const updated = vi.fn(), destroyed = vi.fn();
    const root = start({ picker: { version: 1, description: 'Async picker', validate: () => true,
      create: ctx => { contexts.push(ctx); return new Promise(resolve => pending.push(resolve)); } } });
    const text = (value: string) => `<app key="app" name="picker" value="${value}"/>`;
    view!.update({ messageId: 'one', text: text('a') }); await flush();
    view!.update({ messageId: 'one', text: text('b') }); await flush();
    const node = document.createElement('div'); pending[0]({ node, update: updated, destroy: destroyed }); await flush();
    expect(updated).toHaveBeenLastCalledWith({ data: null, value: 'b' }); expect(root.querySelector('.iui-app')!.contains(node)).toBe(true);
    view!.update({ messageId: 'two', text: text('c') }); await flush();
    expect(destroyed).toHaveBeenCalledOnce(); expect(contexts[0].signal.aborted).toBe(true);
    view!.destroy(); pending[1]({ node: document.createElement('div'), update: updated, destroy: destroyed }); await flush();
    expect(destroyed).toHaveBeenCalledTimes(2); expect(updated).toHaveBeenCalledTimes(1);
  });

  it('isolates missing apps, wrong versions, invalid data and rejected creation from surrounding prose', async () => {
    const create = vi.fn(() => Promise.reject(new Error('Provider unavailable'))), error = vi.fn();
    const root = start({ picker: { version: 1, description: 'Picker', validate: x => x.data !== 'invalid', create } }, { onError: error });
    for (const body of ['<app name="absent"/>', '<app name="picker" version={2}/>', '<app name="picker" data="invalid"/>', '<app name="picker"/>']) {
      view!.update({ messageId: 'm', text: `<column><text>Before</text>${body}<text>After</text></column>` }); await flush();
      expect(root.textContent).toContain('Before'); expect(root.textContent).toContain('After');
      expect(root.querySelector('[role=status]')).not.toBeNull();
    }
    expect(create).toHaveBeenCalledOnce(); expect(error).toHaveBeenCalled();
    expect(() => validateOptions({ apps: { bad: {} as any } })).toThrow(/Invalid app/);
    expect(harness.instances.length).toBeGreaterThan(0);
  });
});
