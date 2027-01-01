'use strict';
const { HTML_LAYOUT, HTML_HEADINGS } = require('./components');
/**
 * The degraded rendering: a static markdown projection of the source, for clients
 * without a sandbox (and for search snippets). Nothing is executed, so dynamic
 * interpolations are dropped and the first branch of every `{#if}` stands in for it.
 */

function toFallback(nodes, ctx = { listDepth: 0 }) {
  const out = [];
  for (const node of nodes) {
    if (node.type === 'text') { out.push(node.value); continue; }
    if (node.type === 'expr' && node.recoveryText !== undefined) {
      // This projection is rendered as Markdown, so escape recovered source to
      // preserve literal text even with a trusted host renderer or table cells.
      if (!node.deferred) out.push(node.recoveryText.replace(/&/g, '&amp;').replace(/[\\`*_[\]{}<>!|~#]/g, '\\$&'));
      continue;
    }
    if (node.type === 'if') {
      if (node.branches.length) out.push(toFallback(node.branches[0].body, ctx));
      continue;
    }
    if (node.type === 'each') { out.push(toFallback(node.body, ctx)); continue; }
    if (node.type !== 'element') continue; // expr / stmt carry no static text
    out.push(elementFallback(node, ctx));
  }
  return out.join('');
}

function elementFallback(node, ctx) {
  const inner = () => toFallback(node.children, ctx).trim();
  if (node.literalMath) return node.literalMath;
  if (node.name === 'math') {
    const tex = node.attrs.find(a => a.name === 'tex' && a.kind === 'string');
    return tex ? `\\(${tex.value}\\)` : '';
  }
  if (node.literalCode || node.fencedSvgSource !== undefined || ['code', 'pre', 'code-block'].includes(node.name)) {
    const value = node.fencedSvgSource ?? node.children.map(child => child.value || '').join('');
    const runs = value.match(/`+/g) || [];
    const size = Math.max(node.inline ? 1 : 3, ...runs.map(run => run.length + 1));
    const fence = '`'.repeat(size);
    return node.inline ? `${fence} ${value} ${fence}` : `\n\n${fence}\n${value}\n${fence}\n\n`;
  }
  if (Object.hasOwn(HTML_HEADINGS, node.name)) return `\n\n${'#'.repeat(Number(node.name[1]))} ${inner()}\n\n`;
  if (HTML_LAYOUT.includes(node.name)) return `\n\n${inner()}\n\n`;
  switch (node.name) {
    case 'br': return ctx.tableCell ? ' / ' : ' '.repeat(2) + '\n';
    case 'div': case 'p': case 'details': case 'blockquote': case 'figure': return `\n\n${inner()}\n\n`;
    case 'summary': case 'figcaption': case 'dt': case 'dd': return `\n${inner()}\n`;
    case 'span': case 'b': case 'strong': case 'i': case 'em':
    case 'small': case 'sub': case 'sup': case 'a':
      return toFallback(node.children, ctx);
    case 'img': {
      const alt = node.attrs.find(a => a.name === 'alt' && a.kind === 'string');
      return alt ? alt.value : '';
    }
    case 'ul': case 'ol': {
      let index = 0;
      return '\n' + node.children.map(child => {
        if (child.type !== 'element' || child.name !== 'li') return toFallback([child], ctx);
        const prefix = node.name === 'ol' ? `${++index}. ` : '- ';
        return '\n' + '  '.repeat(ctx.listDepth || 0) + prefix + toFallback(child.children, { ...ctx, listDepth: (ctx.listDepth || 0) + 1 }).trim();
      }).join('') + '\n\n';
    }
    case 'li': case 'option': return `\n- ${inner()}`;
    case 'title': return `\n\n## ${inner()}\n\n`;
    case 'caption': return `\n${inner()}\n`;
    case 'badge': return ` ${inner()} `;
    case 'button': return ` [${inner()}]`;
    case 'divider': case 'hr': return '\n\n---\n\n';
    case 'list': return `\n${toFallback(node.children, ctx)}\n`;
    case 'list-item': return `\n${'  '.repeat(ctx.listDepth)}- ${inner()}`;
    case 'table-row': return `| ${columnize(node)} |`;
    case 'tr': return `\n| ${columnize(node)} |\n`;
    case 'thead': case 'tbody': case 'tfoot': return toFallback(node.children, ctx);
    case 'chart':
    case 'pie-chart':
    case 'Chart':
      return '\n[图表：当前环境不支持渲染]\n';
    case 'icon':
      return '';
    case 'select':
    case 'segmented-control': {
      const opts = readOptions(node);
      return opts ? `\n${opts.map((o) => `- ${o.label}`).join('\n')}\n当前所选项不可用。\n` : inner();
    }
    default:
      return inner();
  }
}

/**
 * Projection leaves debris (headings whose content was dynamic, rows of empty cells).
 * Drop lines with no letters or digits, keeping list bullets and rules.
 */
function tidyFallback(md) {
  const hasWord = (s) => /[\p{L}\p{N}]/u.test(s);
  let fence = null;
  let blank = true;
  return md
    .split('\n')
    .map((line) => {
      const marker = /^(`{3,})\s*$/.exec(line);
      if (marker && !fence) { fence = marker[1]; blank = false; return line; }
      if (fence) { if (marker && marker[1].length >= fence.length) fence = null; return line; }
      const l = line.trim();
      if (!l) { if (blank) return null; blank = true; return ''; }
      blank = false;
      if (/^#{1,6}\s*$/.test(l)) return null;
      if (/^#{1,6}\s/.test(l) && !hasWord(l.replace(/^#+\s*/, ''))) return null;
      if (l.startsWith('|')) {
        const cells = l.replace(/^\|/, '').replace(/\|$/, '').split('|');
        if (!cells.some(hasWord)) return null;
      }
      // Preserve Markdown hard breaks and list indentation as well as paragraph gaps.
      return hasWord(l) || /^[-*]\s/.test(l) || l === '---' || /^(?:\$\$|\\[\[\]])$/.test(l) ? line : null;
    })
    .filter((line) => line !== null)
    .join('\n')
    .trim();
}

function columnize(row) {
  return row.children
    .filter((c) => c.type === 'element' && ['table-cell', 'td', 'th'].includes(c.name))
    .map((c) => toFallback(c.children, { tableCell: true }).trim())
    .join(' | ');
}

/** `options={[…]}` when it is a JSON literal; dynamic options cannot be projected. */
function readOptions(node) {
  const attr = node.attrs.find((a) => a.name === 'options');
  if (!attr || attr.kind !== 'expr') return null;
  try {
    const v = JSON.parse(attr.value.trim());
    if (Array.isArray(v)) return v.map((o) => ({ label: String(o.label ?? o.value ?? ''), value: o.value }));
  } catch { /* not JSON */ }
  return null;
}

module.exports = { toFallback, tidyFallback };
