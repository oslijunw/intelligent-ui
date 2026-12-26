import { frameBootstrap } from './frame-runtime';
import type { FrameSettings } from './frame-runtime';
import { frameStyles } from './frame-styles';

export interface Resource {
  kind: 'open-intelligent-ui'; schemaVersion: 1;
  title: string; html: string; css: string; js: string;
}
export interface ContinueRequest { text: string; state: Record<string, unknown>; signal: AbortSignal }
export interface FrameInput { data: unknown; value: unknown }
export interface SandboxOptions {
  onContinue?: (request: ContinueRequest) => unknown | Promise<unknown>;
  onError?: (error: Error) => void;
  input?: FrameInput;
  onChange?: (value: unknown) => void;
  /** Only trusted integrations enable inline HTML scripts; legacy tool resources use js. */
  inlineScripts?: boolean;
  /** File downloads are enabled only by an explicit host choice. */
  allowDownloads?: boolean;
  theme?: Record<string, string>;
  maxAssetBytes?: number;
  loadAsset?: (reference: string, kind: 'image' | 'audio' | 'video', signal: AbortSignal) => Promise<{ bytes: ArrayBuffer; mimeType: string }>;
}

function jsonValue(value: unknown) {
  const text = JSON.stringify(value);
  if (typeof text !== 'string') throw new TypeError('AppBlock state must be JSON');
  if (new TextEncoder().encode(text).byteLength > 65536) throw new RangeError('AppBlock state exceeds 64 KiB');
  return JSON.parse(text);
}
const frameInput = (value?: FrameInput): FrameInput => jsonValue({ data: value?.data ?? null, value: value?.value ?? null });

export function validateResource(value: unknown): Resource {
  const r = value as Resource;
  if (!r || r.kind !== 'open-intelligent-ui' || r.schemaVersion !== 1
      || typeof r.title !== 'string' || !r.title.trim() || r.title.length > 200
      || typeof r.html !== 'string' || !r.html.trim()
      || typeof r.css !== 'string' || typeof r.js !== 'string'
      || [r.html, r.css, r.js].some(s => s.length > 524288)) {
    throw new TypeError('Unsupported OpenIntelligentUI resource');
  }
  // Count UTF-8 bytes without relying on a host polyfill.
  if (new TextEncoder().encode(JSON.stringify(r)).length > 1048576) throw new RangeError('UI resource exceeds 1 MiB');
  return { kind: r.kind, schemaVersion: 1, title: r.title, html: r.html, css: r.css, js: r.js };
}

export function frameDocument(resource: Resource, token: string, settings: Partial<FrameSettings> = {}) {
  const config: FrameSettings = { inlineScripts: false, allowDownloads: false, assets: false, theme: {}, maxAssetBytes: 10485760,
    binding: false, input: { data: null, value: null }, ...settings };
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${token}'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src ${config.assets ? 'blob:' : "'none'"}; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${frameStyles}</style></head><body><script nonce="${token}">(${frameBootstrap.toString()})(${json(resource)},${json(token)},${json(config)});</script></body></html>`;
}

export function mount(container: HTMLElement, value: unknown, options: SandboxOptions = {}) {
  const resource = validateResource(value), doc = container.ownerDocument;
  if (options.allowDownloads !== undefined && typeof options.allowDownloads !== 'boolean') throw new TypeError('allowDownloads must be a boolean');
  const maxAssetBytes = options.maxAssetBytes ?? 10485760;
  if (!Number.isSafeInteger(maxAssetBytes) || maxAssetBytes < 1 || maxAssetBytes > 67108864) throw new RangeError('Invalid asset byte budget');
  let input = frameInput(options.input), inputSignature = JSON.stringify(input);
  const bytes = new Uint8Array(20); crypto.getRandomValues(bytes);
  const token = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  const iframe = doc.createElement('iframe');
  iframe.title = resource.title; iframe.setAttribute('sandbox', options.allowDownloads === true ? 'allow-scripts allow-downloads' : 'allow-scripts');
  iframe.referrerPolicy = 'no-referrer'; iframe.style.cssText = 'width:100%;height:200px;border:0;display:block;background:transparent';
  let channel = new MessageChannel(), lifetime = new AbortController(), theme = options.theme ?? {};
  let destroyed = false, connected = false, transferredBytes = 0;
  const fail = (error: unknown) => { if (!destroyed) options.onError?.(error instanceof Error ? error : new Error(String(error))); };
  function bindChannel() {
    const owned = channel, signal = lifetime.signal;
    const active = () => !destroyed && !signal.aborted && channel === owned;
    let lastActionId = 0, pendingActions = 0;
    owned.port1.onmessage = async ({ data }) => {
    if (!active() || !data || typeof data !== 'object') return;
    if (data.type === 'resize') {
      if (typeof data.height === 'number' && Number.isFinite(data.height)) iframe.style.height = `${Math.max(50, Math.min(4000, Math.ceil(data.height)))}px`;
    } else if (data.type === 'error') fail(new Error(String(data.message ?? 'Component failed').slice(0, 500)));
    else if (['continue', 'asset', 'change'].includes(data.type) && Number.isSafeInteger(data.id) && data.id > 0) {
      if (data.id <= lastActionId || pendingActions >= 16) return;
      lastActionId = data.id; pendingActions++;
      try {
        const value = data.value;
        if (data.type === 'change') {
          if (!options.onChange) throw new Error('State binding unavailable');
          const next = jsonValue(value);
          if (JSON.stringify(next) !== JSON.stringify(input.value)) options.onChange(next);
          if (active()) owned.port1.postMessage({ type: 'result', id: data.id, ok: true });
          return;
        }
        if (data.type === 'asset') {
          if (!options.loadAsset || !value || typeof value.reference !== 'string' || value.reference.length > 2048
            || !['image', 'audio', 'video'].includes(value.kind)) throw new TypeError('Invalid asset request');
          const asset = await options.loadAsset(value.reference, value.kind, signal);
          if (!active()) return;
          if (!(asset.bytes instanceof ArrayBuffer) || !asset.bytes.byteLength || asset.bytes.byteLength > maxAssetBytes
            || transferredBytes + asset.bytes.byteLength > maxAssetBytes * 3 || typeof asset.mimeType !== 'string'
            || !asset.mimeType.startsWith(value.kind + '/') || !/^(image|audio|video)\/[\w.+-]+$/.test(asset.mimeType)) throw new TypeError('Invalid media asset or byte budget exceeded');
          transferredBytes += asset.bytes.byteLength;
          owned.port1.postMessage({ type: 'result', id: data.id, ok: true, asset }, [asset.bytes]);
          return;
        }
        if (!value || typeof value.text !== 'string' || !value.text.trim() || value.text.length > 16000
            || (value.state !== undefined && (!value.state || typeof value.state !== 'object' || Array.isArray(value.state)))
            || JSON.stringify(value.state ?? {}).length > 65536) throw new TypeError('Invalid continueConversation arguments');
        if (!options.onContinue) throw new Error('The host has not configured onContinue');
        await options.onContinue({ text: value.text, state: structuredClone(value.state ?? {}), signal });
        if (active()) owned.port1.postMessage({ type: 'result', id: data.id, ok: true });
      } catch (error) {
        if (active()) {
          owned.port1.postMessage({ type: 'result', id: data.id, ok: false, error: String((error as Error)?.message ?? error).slice(0, 500) });
          fail(error);
        }
      } finally { pendingActions--; }
    }
    };
    owned.port1.start();
  }
  const closeChannel = () => {
    lifetime.abort(); channel.port1.onmessage = null; channel.port1.close(); channel.port2.close();
  };
  bindChannel();
  iframe.addEventListener('load', () => {
    if (destroyed) return;
    // insertBefore in older hosts can reload an iframe even though its DOM node
    // survives. A transferred MessagePort cannot be reused by the new document.
    if (connected) { closeChannel(); channel = new MessageChannel(); lifetime = new AbortController(); bindChannel(); }
    connected = true;
    iframe.contentWindow?.postMessage({ type: 'open-intelligent-ui:init', token }, '*', [channel.port2]);
    channel.port1.postMessage({ type: 'input', value: input });
    channel.port1.postMessage({ type: 'theme', value: theme });
  });
  iframe.srcdoc = frameDocument(resource, token, { inlineScripts: Boolean(options.inlineScripts), allowDownloads: options.allowDownloads === true, assets: Boolean(options.loadAsset), theme: options.theme ?? {}, maxAssetBytes,
    input, binding: Boolean(options.onChange) }); container.append(iframe);
  return { element: iframe,
    updateInput(value: FrameInput) {
      if (destroyed) return;
      const next = frameInput(value), signature = JSON.stringify(next);
      if (signature === inputSignature) return;
      input = next; inputSignature = signature;
      channel.port1.postMessage({ type: 'input', value: next });
    },
    updateTheme(value: Record<string, string>) { if (!destroyed) { theme = { ...value }; channel.port1.postMessage({ type: 'theme', value: theme }); } },
    destroy() {
    if (destroyed) return; destroyed = true;
    if (connected) channel.port1.postMessage({ type: 'dispose' });
    closeChannel(); iframe.remove();
  } };
}
