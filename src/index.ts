import { MessageRuntime } from './runtime';
import type { Message } from './runtime';
import { validateOptions } from './policy';
import type { Options } from './policy';
import styles from './styles.css';
import baseStyles from '../vendor/dil/styles.css';

export const protocolVersion = 'dil-1';
export * from './loader';
export { compileSource } from './compiler';
export { componentNames } from './catalog';
export { renderMarkdownWithMath } from './math';
export { createMarkdownEmphasis } from '../vendor/dil/compiler/emphasis.js';
export type { Message } from './runtime';
export type { DiagnosticEvent, DiagnosticOptions, DiagnosticPhase, DiagnosticLevel } from './diagnostics';
export type { Options, UIAction, DisplayMode, ComponentHandle } from './policy';
export type { AssetKind, AssetContext, ResolvedAsset, AssetResolver } from './resources';
export type { AppInput, AppContext, AppInstance, AppDefinition, AppManifest } from './apps';
export { appManifests } from './apps';
export type { AppBlockSource } from './appblocks';
export type { MotionOptions, MotionSetting, GenerationRun } from './motion';

/** No DOM, iframe, Worker, or task is started until the application mounts/updates. */
export function mount(container: HTMLElement, options: Options = {}) {
  validateOptions(options);
  const doc = container.ownerDocument;
  const previous = options.preserveContent ? Array.from(container.childNodes) : [];
  const host = doc.createElement('div'); host.dataset.intelligentUi = '';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style'); style.textContent = baseStyles + '\n' + styles;
  const body = doc.createElement('div'); body.className = 'dil-root';
  const sandboxHost = doc.createElement('div'); sandboxHost.hidden = true;
  shadow.append(style, body, sandboxHost); container.append(host);
  const runtime = new MessageRuntime(body, options, sandboxHost, () => {
    for (const child of previous.splice(0)) if (child.parentNode === container) child.remove();
  }, previous.length > 0);
  let settings = { ...options }, destroyed = false;
  const assertLive = () => { if (destroyed) throw new Error('Intelligent UI instance was destroyed'); };
  return {
    update(message: Message) { assertLive(); runtime.update(message); },
    configure(next: Partial<Options>) {
      assertLive(); const merged = { ...settings, ...next }; validateOptions(merged);
      settings = merged; runtime.configure(settings);
    },
    getState() { assertLive(); return runtime.getState(); },
    destroy() { if (destroyed) return; destroyed = true; runtime.destroy(); host.remove(); },
  };
}
