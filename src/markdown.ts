import { renderProgressiveMarkdown } from './loader';
import { Marked } from 'marked';
import { createMarkdownEmphasis } from '../vendor/dil/compiler/emphasis.js';
import { renderMarkdownWithMath } from './math';

const markdown = new Marked(createMarkdownEmphasis());

export function safeUrl(value: string): string | undefined {
  if (/^#[\w-]*$/.test(value)) return value;
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined; }
  catch { return undefined; }
}

/** Static fallback uses text nodes, never innerHTML or model-authored handlers. */
export function renderMarkdown(container: Element, text: string) {
  renderMarkdownWithMath(container as HTMLElement, text, (node, source) =>
    renderProgressiveMarkdown(node, source, renderPlainMarkdown));
}

function renderPlainMarkdown(container: Element, text: string) {
  const doc = container.ownerDocument;
  const render = (tokens: any[], parent: Node) => {
    for (const token of tokens) {
      let tag: string | undefined;
      switch (token.type) {
        case 'heading': tag = `h${token.depth}`; break;
        case 'paragraph': tag = 'p'; break;
        case 'strong': tag = 'strong'; break;
        case 'em': tag = 'em'; break;
        case 'del': tag = 'del'; break;
        case 'codespan': tag = 'code'; break;
        case 'code': tag = 'pre'; break;
        case 'blockquote': tag = 'blockquote'; break;
        case 'br': tag = 'br'; break;
        case 'hr': tag = 'hr'; break;
        case 'link': tag = safeUrl(token.href) ? 'a' : 'span'; break;
        case 'image': {
          const src = safeUrl(token.href);
          if (src) { const image = doc.createElement('img'); image.src = src; image.alt = token.text; image.loading = 'lazy'; parent.appendChild(image); }
          continue;
        }
        case 'list': {
          const list = doc.createElement(token.ordered ? 'ol' : 'ul');
          for (const item of token.items) { const li = doc.createElement('li'); render(item.tokens, li); list.append(li); }
          parent.appendChild(list); continue;
        }
        case 'html': case 'space': continue;
        default: if (token.tokens) { render(token.tokens, parent); continue; }
      }
      if (!tag) { parent.appendChild(doc.createTextNode(token.text ?? '')); continue; }
      const node = doc.createElement(tag);
      if (tag === 'a') { node.setAttribute('href', safeUrl(token.href)!); node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noopener noreferrer'); }
      if (token.tokens && token.type !== 'code') render(token.tokens, node);
      else node.textContent = token.text ?? '';
      parent.appendChild(node);
    }
  };
  container.replaceChildren();
  render(markdown.lexer(text), container);
}

export function loading(container: Element) {
  if (container.querySelector('[data-iui-loading]')) return;
  const doc = container.ownerDocument;
  const status = doc.createElement('div');
  status.dataset.iuiLoading = ''; status.className = 'iui-loading';
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 32'); svg.setAttribute('aria-hidden', 'true');
  const circle = doc.createElementNS(svg.namespaceURI, 'circle');
  for (const [key, value] of Object.entries({ cx: '16', cy: '16', r: '12', fill: 'none', stroke: 'currentColor', 'stroke-width': '3', 'stroke-dasharray': '50 26' })) circle.setAttribute(key, value);
  svg.append(circle);
  const label = doc.createElement('span'); label.textContent = '正在生成界面…';
  status.append(svg, label); container.append(status);
}
