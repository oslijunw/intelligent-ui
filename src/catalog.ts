import type { Timeline } from './timeline';
import { FACTORIES, mount as mountTree } from '../vendor/dil/renderer/index.js';
import type { ComponentHandle, Options, Tree } from './policy';
import type { RenderLifecycle } from './motion';
import { renderMarkdown } from './markdown';
import { createMediaFactory } from './media';
import { createAppFactory } from './apps';
import type { ComponentError } from './resources';
import { createAppBlockFactory } from './appblock-view';
import type { AppBlockEnvironment } from './appblock-view';
import { htmlComponentNames, htmlFactories, prepareSelects } from './html';
import { createMathFactory, ensureMathStyles, renderMarkdownWithMath } from './math';
import vocabulary from '../vendor/dil/compiler/components.js';

const NS = 'http://www.w3.org/2000/svg';
const common = ['fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'transform'];
const attrs: Record<string, string[]> = {
  svg: ['viewBox', 'width', 'height', 'aria-label'], g: [],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'], circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'], line: ['x1', 'x2', 'y1', 'y2'],
  path: ['d'], polyline: ['points'], polygon: ['points'], 'svg-text': ['x', 'y', 'font-size', 'text-anchor'],
  tspan: ['x', 'y', 'dx', 'dy', 'font-size', 'text-anchor'],
};

const svgFactories = Object.fromEntries(Object.entries(attrs).map(([tag, extra]) => [tag, (props: any): ComponentHandle => {
  const node = document.createElementNS(NS, tag === 'svg-text' ? 'text' : tag);
  const viewport = tag === 'svg' ? document.createElement('div') : null;
  if (viewport) {
    viewport.className = 'iui-diagram'; viewport.tabIndex = 0;
    viewport.setAttribute('role', 'region'); viewport.append(node);
  }
  const allowed = [...common, ...extra];
  const update = (next: any) => {
    for (const attr of allowed) {
      const value = next[attr] ?? next[attr.replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase())];
      if (value == null || /url\s*\(|\\/i.test(String(value))) node.removeAttribute(attr);
      else node.setAttribute(attr, String(value).slice(0, 16384));
    }
    if (viewport) {
      node.setAttribute('role', 'img');
      viewport.setAttribute('aria-label', next['aria-label'] || '图形');
      viewport.hidden = Boolean(next.hidden);
      const box = String(next.viewBox ?? '').trim().split(/[ ,]+/).map(Number);
      const width = Number(next.minWidth ?? 0);
      node.style.minWidth = Number.isFinite(width) && width > 0 ? `${Math.min(width, 10000)}px` : '';
      node.style.maxWidth = node.style.minWidth ? 'none' : '100%';
      // The wrapper participates in layout; a fixed-size SVG must not leave a
      // full-width viewport beside the remaining flex/grid content.
      viewport.style.width = typeof next.width === 'number' ? `${next.width}px` : next.width || '100%';
      viewport.style.flexShrink = next.width != null && next.width !== '' ? '0' : '';
      node.style.width = '100%';
      node.style.height = next.height == null ? 'auto' : '';
      node.style.aspectRatio = box.length === 4 && box[2] > 0 && box[3] > 0 ? `${box[2]} / ${box[3]}` : '';
    }
  };
  update(props);
  return { node: viewport ?? node, childHost: viewport ? node : undefined, update };
}]));

export const componentNames = Object.freeze([...Object.keys(FACTORIES), ...Object.keys(svgFactories), ...htmlComponentNames, 'form', 'math', 'audio', 'video', 'app', 'timeline', 'AppBlock']);

export function createView(container: HTMLElement, options: Options, onEvent: (fn: string, args: unknown[], info?: {restore?: () => void}) => void,
  lifecycle?: RenderLifecycle, onMarkdownError?: (error: unknown) => void, report: ComponentError = () => {},
  appBlocks?: AppBlockEnvironment, timeline?: Timeline, onComponentFailure?: (stage: string) => void) {
  const factories: Record<string, any> = { ...FACTORIES, ...svgFactories };
  if (timeline) factories.timeline = timeline.create;
  ensureMathStyles(container);
  factories.math = createMathFactory(container.ownerDocument, error => report('math-error', error));
  for (const kind of ['image', 'audio', 'video'] as const) factories[kind] = createMediaFactory(kind, container.ownerDocument, options, report);
  factories.app = createAppFactory(container.ownerDocument, options, report);
  factories.AppBlock = createAppBlockFactory(container, options, report, appBlocks);
  for (const [name, tag] of [['markdown-break', 'br'], ['markdown-em', 'em'], ['markdown-del', 'del']]) {
    factories[name] = () => ({ node: container.ownerDocument.createElement(tag), update() {} });
  }
  Object.assign(factories, htmlFactories(container.ownerDocument, factories));
  factories['markdown-fragment'] = (props: any) => {
    const node = document.createElement('div'); node.className = 'iui-markdown';
    let previous: string | undefined, cleanup: void | (() => void);
    const update = (next: any) => {
      const source = String(next.source ?? ''); if (source === previous) return;
      if (typeof cleanup === 'function') cleanup();
      previous = source; cleanup = undefined;
      try {
        if (options.markdownRenderer) cleanup = renderMarkdownWithMath(node, source, options.markdownRenderer);
        else renderMarkdown(node, source);
      } catch (error) { renderMarkdown(node, source); onMarkdownError?.(error); }
    };
    update(props);
    return { node, update, childHost: null, destroy: () => { if (typeof cleanup === 'function') cleanup(); } };
  };
  factories.form = (props: any) => {
    const node = document.createElement('form');
    node.addEventListener('submit', event => event.preventDefault());
    return { node, update: () => {}, readValue: () => Object.fromEntries(new FormData(node)) };
  };
  // Normalize overrides with the same vocabulary used during compilation.
  const resolveName = vocabulary.createNameResolver(Object.keys(options.renderers ?? {}));
  for (const [name, factory] of Object.entries(options.renderers ?? {})) factories[resolveName(name)] = factory;
  const view = mountTree(container, null, { factories, onEvent, ...lifecycle, onComponentFailure,
    onMissingComponent: (tag: string) => report(/^[a-z]/.test(tag) ? 'unsupported-tag' : 'host-component-unavailable', `Unsupported component: <${tag}>`),
  });
  if (!vocabulary.lookupComponent(options.renderers, 'select')) {
    const patch = view.update;
    view.update = (tree: Tree | null) => {
      prepareSelects(tree);
      patch(tree);
    };
  }
  return view;
}
