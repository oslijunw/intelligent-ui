import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { DilSandbox } from '../vendor/dil/sandbox.js';
import { DiagnosticReporter } from '../src/diagnostics';
import { compileSource } from '../src/compiler';

const require = createRequire(import.meta.url);
const { buildFrameHtml, FRAME_SCRIPT, WORKER_SOURCE } = require('../vendor/dil/frame.cjs');
const { JSDOM } = require('jsdom');
const sandboxes: DilSandbox[] = [];
afterEach(() => { sandboxes.splice(0).forEach(sandbox => sandbox.dispose()); vi.useRealTimers(); });

describe('actual iframe transport and packaged sandbox', () => {
  it.each(['generated', 'packaged'])('%s frame has its complete Worker source when it announces readiness', (variant) => {
    let html = buildFrameHtml();
    if (variant === 'packaged') {
      const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8'));
      const bytes = readFileSync('dist/' + manifest.files['intelligent-ui.js'].file, 'utf8');
      const scope: any = { document, window, console, setTimeout, clearTimeout, URL, AbortController, structuredClone };
      runInNewContext(bytes, scope);
      const container = document.createElement('div');
      document.body.append(container);
      const view = scope.IntelligentUI.mount(container);
      try {
        view.update({ messageId: 'boot-order', text: '<text>Ready</text>' });
        html = container.firstElementChild!.shadowRoot!.querySelector('iframe')!.srcdoc;
      } finally { view.destroy(); container.remove(); }
    }
    const readySources: (string | undefined)[] = [];
    // Observe the actual parser order, rather than stubbing an already-loaded template.
    const frame = new JSDOM(html, { runScripts: 'dangerously', beforeParse(window: any) {
      window.postMessage = (message: any) => {
        if (message.kind === 'ready') readySources.push(window.document.getElementById('dil-worker-source')?.content.textContent);
      };
    } });
    try { expect(readySources).toEqual([WORKER_SOURCE]); }
    finally { frame.window.close(); }
  });

  it('reports missing Worker source without announcing readiness', () => {
    const messages: any[] = [];
    runInNewContext(FRAME_SCRIPT, {
      window: { parent: { postMessage: (message: any) => messages.push(message) }, addEventListener() {} },
      document: { readyState: 'complete', getElementById: () => null },
    });
    expect(messages.some(message => message.kind === 'ready')).toBe(false);
    expect(messages).toContainEqual(expect.objectContaining({ kind: 'failure', stage: 'frame_boot',
      error: expect.objectContaining({ message: 'worker source is empty' }) }));
  });

  it('pins the bootstrap by CSP hash, denies external IO, and embeds the Worker', () => {
    const html = buildFrameHtml();
    const hash = createHash('sha256').update(FRAME_SCRIPT).digest('base64');
    expect(html).toContain(`script-src 'sha256-${hash}' 'unsafe-eval'`);
    expect(html).toContain("default-src 'none'"); expect(html).toContain("frame-src 'none'");
    expect(html).toContain('worker-src blob: data:');
    expect(html).not.toContain('connect-src https');
    expect(html).toContain('dil-worker-source');
  });

  it('ignores unrelated windows/protocol versions and forwards only the owned frame', async () => {
    const snapshot = vi.fn(), action = vi.fn();
    const sandbox = new DilSandbox({ frameDocument: buildFrameHtml(), onSnapshot: snapshot, onAction: action });
    sandboxes.push(sandbox);
    const ready = sandbox.connect();
    const frame = sandbox.frame! as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.hasAttribute('src')).toBe(false);
    const send = (data: any, source: Window | null = frame.contentWindow) => window.dispatchEvent(new MessageEvent('message', { source, data }));
    send({ __dilFrame: true, protocolVersion: 1, kind: 'snapshot', tree: {} }, window);
    send({ __dilFrame: true, protocolVersion: 9, kind: 'snapshot', tree: {} });
    expect(snapshot).not.toHaveBeenCalled();
    send({ __dilFrame: true, protocolVersion: 1, kind: 'ready' }); await ready;
    send({ __dilFrame: true, protocolVersion: 1, kind: 'snapshot', tree: { t: 'text' } });
    send({ __dilFrame: true, protocolVersion: 1, kind: 'action', action: { type: 'copy' }, state: {} });
    expect(snapshot).toHaveBeenCalledTimes(1); expect(action).toHaveBeenCalledTimes(1);
    sandbox.dispose(); send({ __dilFrame: true, kind: 'snapshot' }); expect(snapshot).toHaveBeenCalledTimes(1);
  });

  it('carries diagnostic context through the actual frame protocol and host callback', async () => {
    const events: any[] = [], workers: any[] = [], commands: any[] = [];
    const reporter = new DiagnosticReporter(() => ({ onDiagnostic: event => { events.push(event); } }));
    const failure = vi.fn();
    const sandbox = new DilSandbox({ frameDocument: buildFrameHtml(), onFailure: failure,
      onProtocol: entry => reporter.protocol(entry, { messageId: 'm', sourceVersion: 99, streaming: false }) });
    sandboxes.push(sandbox);
    const ready = sandbox.connect(); const frame = sandbox.frame! as HTMLIFrameElement;
    const send = (data: any, source = frame.contentWindow) => window.dispatchEvent(new MessageEvent('message', { source, data }));
    const parent = { postMessage: (data: any) => send(data) };
    let listener!: (event: any) => void;
    class Port {
      peer!: Port; onmessage?: (event: any) => void;
      start() {} close() {}
      postMessage(data: any) { this.peer.onmessage?.({ data }); }
    }
    class Channel {
      port1 = new Port(); port2 = new Port();
      constructor() { this.port1.peer = this.port2; this.port2.peer = this.port1; }
    }
    class Worker {
      onmessage?: (event: any) => void; control?: Port; data?: Port;
      constructor() { workers.push(this); }
      addEventListener() {} terminate() {}
      postMessage(message: any, ports: Port[]) {
        if (message.kind === 'initializeControl') {
          this.control = ports[0]; this.onmessage?.({ data: { kind: 'ready', __dilWorker: true, protocolVersion: 1 } });
        }
        if (message.kind === 'createRunner') {
          this.data = ports[0]; commands.push(message);
          this.data.onmessage = event => {
            commands.push(event.data);
            this.data!.postMessage({ __dilWorker: true, kind: 'response', id: event.data.id, ok: true });
          };
        }
      }
    }
    const timer = vi.fn(() => 1);
    runInNewContext(FRAME_SCRIPT, { window: { parent, URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
      addEventListener(type: string, fn: any) { if (type === 'message') listener = fn; } },
      document: { readyState: 'complete', getElementById: () => ({ content: { textContent: 'source' } }) },
      Worker, Blob, MessageChannel: Channel, setTimeout: timer, clearTimeout() {}, console });
    await ready;
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((data: any) => listener({ source: parent, data }));
    const compiled = compileSource('<text>{missing.deep}</text>');
    const diagnostics = { enabled: true, sourceVersion: 7, streaming: false };
    sandbox.createRunner('m', { compiledDil: compiled.code, diagnostics });
    expect(commands[0].diagnostics).toEqual(diagnostics);
    workers[0].control.postMessage({ kind: 'diagnostic', stage: 'evaluate', phase: 'fallback', detail: {
      sourceVersion: 7, streaming: false, boundary: 'element', location: { line: 1, column: 1 }, count: 4, message: 'private source',
    } });
    expect(events).toContainEqual(expect.objectContaining({ sourceVersion: 7, code: 'expression_failed', count: 4 }));
    expect(JSON.stringify(events)).not.toContain('private');
    sandbox.setCompiledDil({ compiledDil: compiled.code, diagnostics: { ...diagnostics, sourceVersion: 8 } });
    expect(commands.at(-1).data.diagnostics.sourceVersion).toBe(8);
    sandbox.setDiagnostics({ ...diagnostics, enabled: false });
    expect(commands.at(-1)).toMatchObject({ command: 'setDiagnostics', data: { enabled: false } });
    workers[0].data.postMessage({ __dilWorker: true, kind: 'failure', error: { message: 'legacy error' }, stage: 'event', diagnostics });
    expect(failure).toHaveBeenCalledWith({ message: 'legacy error' }, 'event', diagnostics);
    const count = events.length;
    send({ __dilFrame: true, protocolVersion: 1, kind: 'diagnostic', stage: 'evaluate', phase: 'fallback', detail: { sourceVersion: 7, streaming: false } }, window);
    expect(events).toHaveLength(count);
    sandbox.dispose();
    send({ __dilFrame: true, protocolVersion: 1, kind: 'diagnostic', stage: 'evaluate', phase: 'fallback', detail: { sourceVersion: 7, streaming: false } });
    expect(events).toHaveLength(count);
  });

  it('cleans up connection timers on disposal and rejects a frame that never boots', async () => {
    vi.useFakeTimers();
    const sandbox = new DilSandbox({ frameDocument: buildFrameHtml() }); sandboxes.push(sandbox);
    const rejected = expect(sandbox.connect()).rejects.toThrow(/did not become ready/);
    await vi.advanceTimersByTimeAsync(5001); await rejected;
    sandbox.dispose(); expect(document.querySelector('[data-dil-sandbox]')).toBeNull();
    const early = new DilSandbox({ frameDocument: buildFrameHtml() }); sandboxes.push(early);
    const disposed = expect(early.connect()).rejects.toThrow(/disposed/);
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    const timer = early.bootTimer;
    early.dispose(); await disposed;
    expect(clear).toHaveBeenCalledWith(timer); expect(early.frame).toBeNull(); clear.mockRestore();
  });

  it('watchdog terminates and quarantines an unresponsive worker after bounded recovery', () => {
    vi.useFakeTimers();
    const messages: any[] = [], workers: any[] = [];
    let listener: ((event: any) => void) | undefined;
    class FakeWorker {
      onmessage?: (event: any) => void; terminated = false;
      constructor() { workers.push(this); }
      addEventListener() {}
      postMessage(message: any) {
        if (message.kind === 'initializeControl') this.onmessage?.({ data: { __dilWorker: true, kind: 'ready', protocolVersion: 1 } });
      }
      terminate() { this.terminated = true; }
    }
    const parent = { postMessage: (message: any) => messages.push(message) };
    const context = {
      window: { parent, URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} }, addEventListener(type: string, fn: any) { if (type === 'message') listener = fn; } },
      document: { readyState: 'complete', getElementById: () => ({ content: { textContent: 'worker source' } }) },
      Worker: FakeWorker, Blob,
      MessageChannel: class { port1 = { start() {}, close() {}, onmessage: null }; port2 = {}; },
      setTimeout, clearTimeout, console,
    };
    runInNewContext(FRAME_SCRIPT, context);
    listener!({ source: parent, data: { __dilFrame: true, kind: 'createRunner', protocolVersion: 1, runnerId: 'test', compiledDil: '' } });
    vi.advanceTimersByTime(10000);
    expect(messages.some(message => message.kind === 'quarantined')).toBe(true);
    expect(workers.length).toBeLessThanOrEqual(2);
    expect(workers.every(worker => worker.terminated)).toBe(true);
    listener!({ source: parent, data: { __dilFrame: true, kind: 'setCompiledDil', compiledDil: '' } });
    expect(workers.length).toBe(2);
  });

  it('the shipped standalone script imports without mounting DOM or requiring a bundler', () => {
    const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8'));
    const bytes = readFileSync('dist/' + manifest.files['intelligent-ui.js'].file, 'utf8');
    const before = document.body.innerHTML;
    const scope = { document, window, console, setTimeout, clearTimeout, URL, AbortController, structuredClone };
    runInNewContext(bytes, scope);
    const sdk = (scope as any).IntelligentUI;
    expect(document.body.innerHTML).toBe(before); expect(typeof sdk.mount).toBe('function');
    expect(sdk.protocolVersion).toBe('dil-1');
    expect(sdk.compileSource('Plain answer').fallbackMarkdown).toBe('Plain answer');
    const mixed = sdk.compileSource('<CARD><IMG src="attachment://att_photo"><TEXT>After</text></card>');
    expect(mixed.requiredComponents).toEqual([]); expect(mixed.diagnostics).toEqual([]);
    expect(sdk.compileSource('<APPBlock><script>window.KeepCase=1</script></appblock>').appBlocks[0].html).toBe('<script>window.KeepCase=1</script>');
    const diagnostics = vi.fn();
    const container = document.createElement('div'); const view = sdk.mount(container, { mode: 'fallback', onDiagnostic: diagnostics });
    view.update({ messageId: 'standalone', text: 'Hello' });
    expect(container.firstElementChild!.shadowRoot!.textContent).toContain('Hello');
    expect(container.querySelector('iframe')).toBeNull();
    view.update({ messageId: 'standalone', text: '<input value={missing} onChange={setMissing}/>' });
    expect(diagnostics).toHaveBeenCalledWith(expect.objectContaining({ code: 'implicit_state', action: 'declared', messageId: 'standalone' }));
    view.destroy();
  });
});
