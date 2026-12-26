import { validateMotion } from './motion';
import type { MotionSetting } from './motion';
import type { AssetResolver, ResolvedAsset } from './resources';
import type { AppDefinition } from './apps';
import type { DiagnosticInput, DiagnosticSettings } from './diagnostics';
import vocabulary from '../vendor/dil/compiler/components.js';

export type DisplayMode = 'rich' | 'fallback' | 'hidden';
export interface Tree { t: string; v?: string; p?: Record<string, any>; c?: Tree[] }
export interface UIAction {
  type: 'copy' | 'open_url' | 'continue_conversation';
  params: Record<string, string>;
  state: Record<string, unknown>;
  messageId: string;
  signal: AbortSignal;
}
export interface ComponentHandle {
  node: Element;
  update(props: Record<string, any>): void;
  /** null means the trusted factory owns its entire content. */
  childHost?: Element | null;
  readValue?: (event: Event) => unknown;
  events?: Record<string, string>;
  destroy?: () => void;
}
export interface Options extends DiagnosticSettings {
  /** Named JSON state used only when this mount initializes its first message. */
  initialState?: Record<string, unknown>;
  /** Model-authored iframe apps; disabling this never enables code in the DIL Worker. */
  appBlocks?: false | { maxBlocks?: number; maxAssetBytes?: number; allowDownloads?: boolean };
  /** Trusted host resource resolver. Defaults to same-origin /files/ attachments and HTTP(S). */
  resolveAsset?: AssetResolver;
  onAssetPreview?: (asset: ResolvedAsset & { reference: string; alt: string }) => void;
  /** Trusted host implementations, never model-authored component code. */
  apps?: Record<string, AppDefinition>;
  /** Trusted host Markdown renderer; sanitize model input before creating DOM. */
  markdownRenderer?: (container: HTMLElement, source: string) => void | (() => void);
  /** Render complete, supported static SVG code fences; defaults to source code. */
  renderSvgFences?: boolean;
  motion?: MotionSetting;
  mode?: DisplayMode;
  /** Replace existing host prose only after the first successful paint. */
  preserveContent?: boolean;
  renderStrategy?: 'progressive' | 'complete';
  componentPolicy?: Record<string, 'allow' | 'hide' | 'fallback'>;
  renderers?: Record<string, (props: Record<string, any>, context: any) => ComponentHandle>;
  onAction?: (action: UIAction) => void | Promise<void>;
  onStateChange?: (snapshot: { messageId: string; state: Record<string, unknown>; signal: AbortSignal }) => void;
  onError?: (error: { code: string; message: string; messageId: string }) => void;
}
export function validateOptions(options: Options): void {
  if (options.initialState !== undefined) {
    if (!options.initialState || typeof options.initialState !== 'object' || Array.isArray(options.initialState)) throw new TypeError('initialState must be an object');
    const validate = (value: unknown, depth = 0): void => {
      if (depth > 16 || typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint'
          || typeof value === 'undefined' || (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('initialState must contain finite JSON values');
      if (value && typeof value === 'object') {
        if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new TypeError('initialState must contain JSON objects');
        for (const child of Object.values(value)) validate(child, depth + 1);
      }
    };
    validate(options.initialState);
    if (new TextEncoder().encode(JSON.stringify(options.initialState)).length > 32768) throw new TypeError('initialState exceeds 32 KiB');
  }
  vocabulary.assertUniqueNames(Object.keys(options.renderers ?? {}));
  vocabulary.assertUniqueNames(Object.keys(options.componentPolicy ?? {}));
  if (options.onDiagnostic !== undefined && typeof options.onDiagnostic !== 'function') throw new TypeError('onDiagnostic must be a function');
  if (options.diagnostics !== undefined && (!options.diagnostics || typeof options.diagnostics !== 'object' || Array.isArray(options.diagnostics)
    || (options.diagnostics.streaming !== undefined && typeof options.diagnostics.streaming !== 'boolean'))) throw new TypeError('Invalid diagnostics options');
  if (options.appBlocks !== undefined && options.appBlocks !== false) {
    if (!options.appBlocks || typeof options.appBlocks !== 'object' || Array.isArray(options.appBlocks)) throw new TypeError('Invalid AppBlock options');
    if (options.appBlocks.allowDownloads !== undefined && typeof options.appBlocks.allowDownloads !== 'boolean') throw new TypeError('AppBlock allowDownloads must be a boolean');
    for (const [name, max] of [['maxBlocks', 16], ['maxAssetBytes', 67108864]] as const) {
      const value = options.appBlocks[name];
      if (value !== undefined && (!Number.isSafeInteger(value) || value < 1 || value > max)) throw new RangeError(`Invalid AppBlock ${name}`);
    }
  }
  for (const name of ['resolveAsset', 'onAssetPreview'] as const) {
    if (options[name] !== undefined && typeof options[name] !== 'function') throw new TypeError(`${name} must be a function`);
  }
  if (options.apps !== undefined && (!options.apps || typeof options.apps !== 'object' || Array.isArray(options.apps))) throw new TypeError('apps must be a registry');
  for (const [name, app] of Object.entries(options.apps ?? {})) {
    if (!/^[a-z][a-z0-9-]*$/.test(name) || !app || !Number.isSafeInteger(app.version) || app.version < 1
      || typeof app.description !== 'string' || !app.description.trim() || typeof app.validate !== 'function' || typeof app.create !== 'function') {
      throw new TypeError(`Invalid app definition: ${name}`);
    }
  }
  if (options.markdownRenderer !== undefined && typeof options.markdownRenderer !== 'function') throw new TypeError('markdownRenderer must be a function');
  if (options.renderSvgFences !== undefined && typeof options.renderSvgFences !== 'boolean') throw new TypeError('renderSvgFences must be a boolean');
  validateMotion(options.motion);
  if (options.mode && !['rich', 'fallback', 'hidden'].includes(options.mode)) throw new TypeError('Invalid display mode');
  if (options.preserveContent !== undefined && typeof options.preserveContent !== 'boolean') throw new TypeError('Invalid preserveContent');
  if (options.renderStrategy && !['progressive', 'complete'].includes(options.renderStrategy)) throw new TypeError('Invalid render strategy');
  for (const value of Object.values(options.componentPolicy ?? {})) {
    if (!['allow', 'hide', 'fallback'].includes(value)) throw new TypeError('Invalid component policy');
  }
}

export function applyPolicy(tree: Tree | null, options: Options, depth = 0, count = { value: 0 }, diagnostic?: (event: DiagnosticInput) => void): Tree | null {
  if (!tree) return null;
  if (depth > 64 || ++count.value > 6000) {
    diagnostic?.({ phase: 'render', level: 'warn', code: 'tree_budget', action: 'dropped' }); return null;
  }
  if (tree.t === '#text') return { t: '#text', v: String(tree.v ?? '').slice(0, 65536) };
  const rule = vocabulary.lookupComponent(options.componentPolicy, tree.t);
  if (rule === 'hide' || rule === 'fallback') diagnostic?.({ phase: 'render', level: 'info', code: 'component_policy', action: rule === 'hide' ? 'hidden' : 'fallback' });
  if (rule === 'hide') return null;
  if (rule === 'fallback') return { t: 'text', c: [{ t: '#text', v: '此组件已禁用' }] };
  if (tree.t.toLowerCase() === 'style' && !vocabulary.lookupComponent(options.renderers, 'style') &&
      (tree.c ?? []).every(child => child.t === '#text' && !child.v?.trim())) return null;
  return {
    t: tree.t, p: tree.p ?? {},
    c: (Array.isArray(tree.c) ? tree.c : []).map(child => applyPolicy(child, options, depth + 1, count, diagnostic)).filter((child): child is Tree => child !== null),
  };
}
