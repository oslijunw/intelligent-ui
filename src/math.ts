import katex from 'katex';
import katexStyles from 'katex/dist/katex.min.css';
import parser from '../vendor/dil/compiler/parser.js';
import type { ComponentHandle } from './policy';

const mathLayout = `
.iui-math { color: inherit; overflow-wrap: normal; }
.iui-math-display { display: block; max-width: 100%; min-width: 0; overflow-x: auto; overscroll-behavior-x: contain; }
.iui-math-display > .katex-display { margin: .75em 0; padding: 2px 0; }
.iui-math-display > .katex-display > .katex { text-align: start; }
.iui-math-fallback { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
`;

/** Fonts also live at document scope: some browsers don't load shadow @font-face. */
export function ensureMathStyles(container: Element) {
  const doc = container.ownerDocument;
  const install = (parent: ParentNode & Node) => {
    if (parent.querySelector('style[data-iui-math-style]')) return;
    const style = doc.createElement('style'); style.dataset.iuiMathStyle = '';
    style.textContent = katexStyles + mathLayout; parent.appendChild(style);
  };
  install(doc.head);
  const root = container.getRootNode();
  if (root.nodeType === 11) install(root as ShadowRoot);
}

export function renderMath(node: HTMLElement, tex: string, display = false, fallback = tex, pending = false, onError?: (error: unknown) => void) {
  node.className = 'iui-math' + (display ? ' iui-math-display' : '');
  if (display) { node.tabIndex = 0; node.setAttribute('aria-label', '数学公式'); }
  else { node.removeAttribute('tabindex'); node.removeAttribute('aria-label'); }
  try {
    if (pending) throw null;
    if (tex.length > 16384) throw new RangeError('Formula exceeds 16 KiB');
    katex.render(tex, node, { displayMode: display, output: 'htmlAndMathml',
      throwOnError: true, trust: false, strict: 'ignore', maxExpand: 500, maxSize: 20 });
  } catch (error) {
    node.textContent = fallback;
    node.classList.add('iui-math-fallback');
    if (!pending) onError?.(error);
  }
}

export function createMathFactory(doc: Document, onError?: (error: unknown) => void) {
  return (initial: Record<string, any>): ComponentHandle => {
    const node = doc.createElement('span'); let previous = '';
    const update = (props: Record<string, any>) => {
      const tex = String(props.tex ?? ''), display = Boolean(props.display), pending = Boolean(props.pending);
      const source = String(props.source ?? tex), key = JSON.stringify([tex, display, pending, source]);
      if (previous === key) return;
      previous = key; renderMath(node, tex, display, source, pending, onError);
    };
    update(initial); return { node, update, childHost: null };
  };
}

/** Protect math before a host Markdown parser can consume backslashes/braces.
 * Only opaque parser math nodes become placeholders; code/attributes/JS never do.
 * The host sanitizes prose first; the trusted renderer then supplies formula DOM.
 */
export function renderMarkdownWithMath(container: HTMLElement, source: string,
  render: (container: HTMLElement, source: string) => void | (() => void)) {
  if (!/[\\$]/.test(source)) return render(container, source);
  const formulas: any[] = [];
  const visit = (nodes: any[]) => nodes.forEach(node => {
    if (node.literalMath) formulas.push(node);
    else if (node.children) visit(node.children);
    else if (node.branches) node.branches.forEach((branch: any) => visit(branch.body));
    else if (node.body) visit(node.body);
  });
  visit(parser.parse(source).nodes);
  if (!formulas.length) return render(container, source);
  ensureMathStyles(container);
  let prefix = 'IUIFORMULASLOT';
  while (source.includes(prefix)) prefix += 'X';
  let cursor = 0, protectedSource = '';
  formulas.sort((a, b) => a.pos - b.pos).forEach((formula, index) => {
    // Math delimiters are punctuation. Keep that boundary while Markdown decides
    // emphasis, e.g. **例如：**\(x\); a word-only slot changes the closing ** rule.
    protectedSource += source.slice(cursor, formula.pos) + '\u27e6' + prefix + index + 'END\u27e7';
    cursor = formula.end;
  });
  protectedSource += source.slice(cursor);
  const cleanup = render(container, protectedSource);
  const walker = container.ownerDocument.createTreeWalker(container, 4);
  const textNodes: Text[] = []; let current: Node | null;
  while ((current = walker.nextNode())) textNodes.push(current as Text);
  const pattern = new RegExp('\u27e6' + prefix + '(\\d+)END\u27e7', 'g');
  for (const text of textNodes) {
    if (text.parentElement?.closest('pre,code,script,style,textarea,.katex')) continue;
    const value = text.data; let start = 0;
    const fragment = container.ownerDocument.createDocumentFragment();
    for (const match of value.matchAll(pattern)) {
      const formula = formulas[Number(match[1])]; if (!formula) continue;
      fragment.append(value.slice(start, match.index));
      const props = Object.fromEntries(formula.attrs.map((attr: any) => [attr.name, attr.kind === 'expr' ? attr.value === 'true' : attr.value]));
      const node = container.ownerDocument.createElement('span');
      renderMath(node, props.tex, props.display, props.source, props.pending); fragment.append(node);
      start = match.index! + match[0].length;
    }
    if (start) { fragment.append(value.slice(start)); text.replaceWith(fragment); }
  }
  return cleanup;
}
