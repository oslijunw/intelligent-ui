import type { ComponentHandle, Options } from './policy';
import { resolveAsset } from './resources';
import type { AssetResolver, ComponentError } from './resources';

export interface AppInput { data: unknown; value: unknown }
export interface AppContext {
  document: Document;
  signal: AbortSignal;
  /** Emit a JSON value from a user interaction, not initialization or update. */
  emit(value: unknown): void;
  resolveAsset: AssetResolver;
}
export interface AppInstance {
  node: HTMLElement;
  update(input: AppInput): void;
  destroy(): void;
}
export interface AppDefinition {
  version: number;
  description: string;
  /** JSON Schema describing {data,value}, also supplied to the model by the host. */
  inputSchema?: Record<string, unknown>;
  validate(input: AppInput): boolean;
  create(context: AppContext): AppInstance | Promise<AppInstance>;
}
export interface AppManifest { name: string; version: number; description: string; inputSchema?: Record<string, unknown> }

/** Export the same catalog for the host's model-side IntelligentUI.apps configuration. */
export function appManifests(apps: Record<string, AppDefinition>): AppManifest[] {
  return Object.entries(apps).map(([name, definition]) => ({ name, version: definition.version,
    description: definition.description, ...(definition.inputSchema ? { inputSchema: definition.inputSchema } : {}) }));
}

function jsonValue(value: unknown): unknown {
  const text = JSON.stringify(value ?? null);
  if (typeof text !== 'string') throw new TypeError('App values must be JSON');
  if (new TextEncoder().encode(text).byteLength > 65536) throw new RangeError('App data exceeds 64 KiB');
  return JSON.parse(text);
}

export function createAppFactory(doc: Document, options: Options, report: ComponentError) {
  return (initial: Record<string, any>): ComponentHandle => {
    const node = doc.createElement('section'); node.className = 'iui-app';
    const status = doc.createElement('p'); status.setAttribute('role', 'status');
    let identity = '', signature = '', controller: AbortController | undefined, instance: AppInstance | undefined;
    const releases = new Set<() => void>();
    let input: AppInput = { data: null, value: null }, applying = false, ready = false;
    const dispose = () => {
      ready = false; controller?.abort(); controller = undefined;
      const previous = instance; instance = undefined;
      try { previous?.destroy(); } catch (error) { report('app-error', error); }
      for (const release of [...releases]) release();
      node.replaceChildren(); signature = '';
    };
    const fail = (error: unknown) => {
      dispose(); identity = ''; status.textContent = '应用暂时无法显示'; node.append(status); report('app-error', error);
    };
    const apply = () => {
      if (!instance) return;
      applying = true;
      try { instance.update(jsonValue(input) as AppInput); }
      finally { applying = false; }
    };
    const update = (props: Record<string, any>) => {
      node.hidden = Boolean(props.hidden);
      node.setAttribute('aria-label', String(props.title ?? props.name ?? '应用'));
      const name = String(props.name ?? ''), version = props.version ?? 1;
      const definition = Object.hasOwn(options.apps ?? {}, name) ? options.apps![name] : undefined;
      if (!definition || definition.version !== version) {
        if (identity !== `missing:${name}:${version}`) {
          dispose(); identity = `missing:${name}:${version}`; status.textContent = `应用不可用：${name || '未指定'}`; node.append(status);
          report('app-unavailable', new Error('App is not registered at the requested version'));
        }
        return;
      }
      try {
        const next = jsonValue({ data: props.data ?? null, value: props.value ?? null }) as AppInput;
        if (definition.validate(next) !== true) throw new TypeError('Invalid app input');
        const nextSignature = JSON.stringify(next), nextIdentity = `${name}:${version}`;
        if (identity === nextIdentity) {
          if (signature !== nextSignature) { input = next; signature = nextSignature; apply(); }
          return;
        }
        dispose(); identity = nextIdentity; signature = nextSignature; input = next;
        status.textContent = '正在加载应用…'; node.append(status);
        const current = controller = new AbortController();
        // A Promise boundary catches synchronous factories and allows immediate disposal.
        void Promise.resolve().then(() => {
          if (current.signal.aborted) return;
          return definition.create({ document: doc, signal: current.signal,
            async resolveAsset(reference, context) {
              const request = new AbortController();
              const abort = () => request.abort();
              for (const signal of [current.signal, context.signal]) {
                if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
              }
              try {
                const asset = await resolveAsset(reference, { kind: context.kind, signal: request.signal }, doc.baseURI, options.resolveAsset);
                let released = false;
                const release = () => {
                  if (released) return;
                  released = true; releases.delete(release);
                  try { asset.release?.(); } catch (error) { report('asset-error', error); }
                };
                if (current.signal.aborted) { release(); throw new DOMException('App disposed', 'AbortError'); }
                releases.add(release);
                return { ...asset, release };
              } finally {
                for (const signal of [current.signal, context.signal]) signal.removeEventListener('abort', abort);
              }
            },
            emit(value) {
              if (current.signal.aborted || !ready || applying) return;
              try { node.dispatchEvent(new CustomEvent('iui-app-change', { detail: jsonValue(value) })); }
              catch (error) { report('app-error', error); }
            },
          });
        }).then(created => {
          if (!created) return;
          if (current.signal.aborted) { created.destroy(); return; }
          if (!created.node || created.node.nodeType !== 1 || typeof created.update !== 'function' || typeof created.destroy !== 'function') {
            created.destroy?.(); throw new TypeError('Invalid app instance');
          }
          instance = created; apply(); node.replaceChildren(created.node); ready = true;
        }).catch(error => { if (!current.signal.aborted) fail(error); });
      } catch (error) { fail(error); }
    };
    update(initial);
    return { node, childHost: null, update, events: { 'iui-app-change': 'onChange' },
      readValue: event => (event as CustomEvent).detail,
      destroy() { dispose(); identity = ''; },
    };
  };
}
