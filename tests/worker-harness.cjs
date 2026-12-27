const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SOURCE = fs.readFileSync(path.join(__dirname, '../vendor/dil/worker.js'), 'utf8');

// Runs the actual shipped Worker in its own VM realm. No framework, model or
// protocol simulation: compiled source, controls and callbacks are real.
function createWorkerHarness(onMessage = () => {}) {
  const messages = [];
  const context = vm.createContext({ postMessage() {}, close() {} });
  context.self = context;
  vm.runInContext(SOURCE, context, { timeout: 1000 });
  const port = {
    onmessage: null, start() {}, close() {},
    postMessage(message) { messages.push(message); onMessage(message); },
  };
  const invoke = (expression, event) => {
    context.__hostEvent = event;
    try { vm.runInContext(expression, context, { timeout: 250 }); }
    finally { delete context.__hostEvent; }
  };
  invoke('self.onmessage(__hostEvent)', { data: { __dilWorker: true, kind: 'initializeControl' }, ports: [{ ...port }] });
  return {
    messages,
    get latest() { return messages.filter(message => message.kind === 'snapshot').at(-1); },
    createRunner(runnerId, payload) {
      invoke('self.onmessage(__hostEvent)', { data: { __dilWorker: true, protocolVersion: 1, kind: 'createRunner', runnerId, ...payload }, ports: [port] });
    },
    timelineFrame(seconds) {
      context.__hostPort = port;
      try { invoke('__hostPort.onmessage(__hostEvent)', { data: { __dilWorker: true, kind: 'command', command: 'timelineFrame', data: seconds } }); }
      finally { delete context.__hostPort; }
    },
    setCompiledDil(payload) {
      context.__hostPort = port;
      try { invoke('__hostPort.onmessage(__hostEvent)', { data: { __dilWorker: true, kind: 'command', command: 'setCompiledDil', id: 'update', data: payload } }); }
      finally { delete context.__hostPort; }
    },
    setDiagnostics(diagnostics) { port.onmessage({ data: { __dilWorker: true, kind: 'command', command: 'setDiagnostics', data: diagnostics } }); },
    trigger(fnId, args) { invoke('self.onmessage(__hostEvent)', { data: { __dilWorker: true, kind: 'trigger', fnId, args } }); },
    async flush() { await Promise.resolve(); await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); },
  };
}

/** @type {TestSandbox[]} */
const instances = [];
class TestSandbox {
  constructor(callbacks) {
    this.callbacks = callbacks; this.connected = false; this.disposed = false;
    this.worker = createWorkerHarness(message => {
      if (this.disposed) return;
      if (message.kind === 'snapshot') callbacks.onSnapshot?.(message);
      if (message.kind === 'stateChanged') callbacks.onStateChange?.(message.state);
      if (message.kind === 'action') callbacks.onAction?.(message.action, message.state);
      if (message.kind === 'failure') callbacks.onFailure?.(message.error, message.stage, message.diagnostics);
      if (message.kind === 'diagnostic') callbacks.onProtocol?.({ dir: 'frame:diag', kind: `${message.stage}:${message.phase}`, detail: message.detail });
    });
    instances.push(this);
  }
  async connect() { this.connected = true; }
  createRunner(id, payload) { this.worker.createRunner(id, payload); }
  setCompiledDil(payload) { this.worker.setCompiledDil(payload); }
  setDiagnostics(diagnostics) { this.worker.setDiagnostics(diagnostics); }
  timelineFrame(seconds) { this.worker.timelineFrame(seconds); }
  trigger(fn, args) { this.worker.trigger(fn, args); }
  dispose() { this.disposed = true; this.connected = false; }
}
function text(tree) {
  if (!tree) return '';
  if (Array.isArray(tree)) return tree.map(text).join('');
  return tree.t === '#text' ? tree.v : (tree.c || []).map(text).join('');
}
function nodes(tree, tag, out = []) {
  if (!tree) return out;
  if (tree.t === tag) out.push(tree);
  (tree.c || []).forEach(child => nodes(child, tag, out)); return out;
}
module.exports = { createWorkerHarness, TestSandbox, instances, text, nodes };
