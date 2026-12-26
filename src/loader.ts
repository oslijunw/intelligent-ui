export { inspectSource } from './preflight';

/** One in-flight download per host. The host owns URLs, integrity and caching. */
export function createLoader<T>(fetchRuntime: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  function load() {
    return pending ??= Promise.resolve().then(fetchRuntime).finally(() => { pending = undefined; });
  }
  return { load, preload: load };
}

type Renderer = (node: HTMLElement, source: string) => void;
const prefixes = new WeakMap<HTMLElement, { source: string; last: ChildNode; render: Renderer }>();

// Only commit standalone paragraphs and ATX headings at a blank line. Lists,
// definitions, tables, code, inline HTML and math can depend on later lines.
// Keep those together for the host's original parser and sanitization policy.
function safeBoundary(text: string) {
  let start = 0;
  while (start < text.length) {
    const end = text.indexOf('\n\n', start);
    if (end < 0) break;
    const block = text.slice(start, end);
    if (!block || block.includes('IUIFORMULASLOT') || /[\n\r\x60~<>|\[\]\\$]/.test(block) ||
        /^(?:\s|[-+*](?:\s|$)|\d+[.)]\s|(?:[*_-]\s*){3,}$)/.test(block)) break;
    start = end + 2;
    while (text[start] === '\n') start++;
  }
  return start;
}

/** For Markdown renderers that replace their container's children, with no cleanup hook. */
export function renderProgressiveMarkdown(node: HTMLElement, source: string, render: Renderer) {
  const old = prefixes.get(node);
  const keep = old && old.render === render && old.last.parentNode === node && source.startsWith(old.source) ? old : undefined;
  const offset = keep?.source.length ?? 0;
  if (!keep) prefixes.delete(node);
  const tail = source.slice(offset);
  const split = safeBoundary(tail);
  if (!keep && !split) {
    render(node, source);
    return;
  }
  // Leave the stable DOM connected. The detached target holds only the tail,
  // including any old table state needed by the host's pagination code.
  const target = node.ownerDocument.createElement('div');
  if (keep) {
    while (keep.last.nextSibling) target.append(keep.last.nextSibling);
  } else {
    while (node.firstChild) target.append(node.firstChild);
  }
  if (split) {
    const stable = node.ownerDocument.createElement('div');
    render(stable, tail.slice(0, split));
    node.append(...stable.childNodes);
  }
  const last = node.lastChild;
  if (tail.length > split) {
    render(target, tail.slice(split));
    node.append(...target.childNodes);
  }
  if (last) prefixes.set(node, { source: source.slice(0, offset + split), last, render });
}
