'use strict';
const { Marked, Lexer } = require('marked');
const { createMarkdownEmphasis } = require('./emphasis');
const { parse } = require('./parser');
const { readBalanced } = require('./scanner');
/**
 * Markdown lowering — prose text runs → DIL elements, as the real compiler does:
 *
 *   ## 标题                 → <title size="lg">
 *   段落 **粗体** 文字       → <text>段落 <bold>粗体</bold> 文字</text>
 *   1. 第一项 / - 一项      → <list marker="number"> <list-item><text>…</text></list-item>
 *   `code`                 → <code>
 *
 * (Captured evidence: `## 这个示例体现了什么？` compiles to `__dil.jsx("title",
 * {"size":"lg"},…)` and `**收入渠道结构**` to `__dil.jsx("text",null,__dil.jsx("bold",…))`.)
 *
 * Only text that sits *between* blocks is lowered; text inside a component is left
 * as-is except for inline `**bold**`. Lowering happens on the AST, after parsing, so
 * the parser and its diagnostics are untouched.
 */

const HEADING = /^(#{1,6})\s+(.*)$/;
const ORDERED = /^\d+[.)]\s+(.*)$/;
const BULLET = /^[-*+]\s+(.*)$/;
const RULE = /^(-{3,}|\*{3,}|_{3,})$/;
const FENCE = /^```[\w-]*$/;

/** Inline markdown → array of text nodes and `bold` / `code` elements. */
function inline(text, pos) {
  return inlineNodes([{ type: 'text', value: text, pos }]);
}

const inlineMarkdown = new Marked(createMarkdownEmphasis());

/** Parse source Markdown while keeping expressions and literal code as opaque AST atoms. */
function opaqueRun(nodes) {
  // Code, expression and inline math delimiters have punctuation boundaries.
  let prefix = '\u27e6DIL';
  while (nodes.some(node => node.type === 'text' && node.value.includes(prefix))) prefix += 'X';
  const slots = [], pos = nodes[0].pos;
  const source = nodes.map(node => {
    if (node.type === 'text' && !node.raw) return node.value;
    return prefix + (slots.push(node) - 1) + '\u27e7';
  }).join('');
  const slot = new RegExp(prefix + '(\\d+)\u27e7', 'g');
  function text(value) {
    const result = []; let start = 0;
    for (const match of value.matchAll(slot)) {
      if (match.index > start) result.push({ type: 'text', value: value.slice(start, match.index), pos });
      result.push(slots[Number(match[1])]); start = match.index + match[0].length;
    }
    if (start < value.length) result.push({ type: 'text', value: value.slice(start), pos });
    return result;
  }
  return { source, pos, prefix, text };
}

function inlineNodes(nodes) {
  if (!nodes.length) return [];
  const { source, pos, prefix, text } = opaqueRun(nodes);
  function convert(tokens) {
    return tokens.flatMap(token => {
      if (token.type === 'strong') return [el('bold', convert(token.tokens), pos)];
      if (token.type === 'em' || token.type === 'del') return [el('markdown-' + token.type, convert(token.tokens), pos)];
      if (token.type === 'br') return [el('markdown-break', [], pos)];
      if (token.type === 'codespan') return [el('code', text(token.text), pos)];
      if (token.type === 'link' && !token.href.includes(prefix)) return [el('link', convert(token.tokens), pos, [attr('href', token.href)])];
      if (token.type === 'text' && token.tokens) return convert(token.tokens);
      return text(token.type === 'escape' || token.type === 'text' ? token.text : token.raw ?? token.text ?? '');
    });
  }
  return convert(Lexer.lexInline(source, inlineMarkdown.defaults));
}

function el(name, children, pos, attrs = []) {
  return { type: 'element', name, attrs, children, pos, end: pos, closed: true, synthetic: true };
}

const attr = (name, value) => ({ name, kind: 'string', value });

/**
 * Lower one prose text run into block elements. Consecutive non-blank lines form a
 * paragraph; list items group into one list; headings and rules stand alone.
 */
function lowerBlock(text, pos, parseInline = value => inline(value, pos)) {
  const out = [];
  let para = [];
  let list = null;

  const flushPara = () => {
    if (para.length) out.push(el('text', parseInline(para.join('\n').trimEnd()), pos));
    para = [];
  };
  const flushList = () => {
    if (list) out.push(list.node);
    list = null;
  };

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    if (FENCE.test(line)) { flushPara(); flushList(); continue; } // ```html around the markup

    let m;
    if ((m = HEADING.exec(line))) {
      flushPara(); flushList();
      const size = m[1].length <= 2 ? 'lg' : 'md';
      out.push(el('title', parseInline(m[2]), pos, [attr('size', size)]));
    } else if (RULE.test(line)) {
      flushPara(); flushList();
      out.push(el('divider', [], pos));
    } else if ((m = ORDERED.exec(line)) || (m = BULLET.exec(line))) {
      flushPara();
      const marker = ORDERED.test(line) ? 'number' : 'bullet';
      if (!list || list.marker !== marker) {
        flushList();
        list = { marker, node: el('list', [], pos, marker === 'number' ? [attr('marker', 'number')] : []) };
      }
      list.node.children.push(el('list-item', [el('text', parseInline(m[1]), pos)], pos));
    } else {
      flushList();
      para.push(raw.trimStart());
    }
  }
  flushPara();
  flushList();
  return out;
}

/**
 * Walk the AST.
 *
 *   document level  (root, and if/each bodies at root) — prose becomes blocks
 *   inside elements — only inline `**bold**` / `code` is lowered, and only when the
 *                     run has block syntax on its own lines is it split into blocks.
 *                     Wrapping every run would break `count: {n}`, whose text and
 *                     expression must stay one flow inside a flex container.
 */
function lowerBlockNodes(nodes) {
  if (!nodes.length) return [];
  const run = opaqueRun(nodes);
  return lowerBlock(run.source, run.pos, line => inlineNodes(run.text(line)));
}

function lowerMarkdown(nodes, { document = true, inlineOnly = false } = {}) {
  const out = []; let run = [];
  const flush = () => {
    if (!run.length) return;
    const block = !inlineOnly && (document || run.some(n => n.type === 'text' && !n.raw && hasBlockSyntax(n.value)));
    out.push(...(block ? lowerBlockNodes(run) : inlineNodes(run)));
    run = [];
  };
  for (const node of nodes) {
    if (node.type === 'text' || node.type === 'expr' || (node.type === 'element' && node.inline)) run.push(node);
    else { flush(); out.push(lowerChildren(node, document, inlineOnly)); }
  }
  flush(); return out;
}

function lowerChildren(n, document, inlineOnly = false) {
  if (n.type === 'if') return { ...n, branches: n.branches.map((b) => ({ ...b, body: lowerMarkdown(b.body, { document, inlineOnly }) })) };
  if (n.type === 'each') return { ...n, body: lowerMarkdown(n.body, { document, inlineOnly }) };
  if (n.type === 'element' && n.name === 'svg') return { ...n, children: svgChildren(n.children) };
  if (n.type === 'element' && !n.synthetic) return { ...n, children: lowerMarkdown(n.children, { document: false, inlineOnly: inlineOnly || n.name === 'text' || n.name === 'button' }) };
  return n;
}

/** SVG content stays in its namespace; prose lowering would insert HTML spans/divs. */
function svgChildren(nodes) {
  return nodes.map(node => {
    if (node.type === 'if') return { ...node, branches: node.branches.map(branch => ({ ...branch, body: svgChildren(branch.body) })) };
    if (node.type === 'each') return { ...node, body: svgChildren(node.body) };
    if (node.type === 'element') return { ...node, name: node.name === 'text' ? 'svg-text' : node.name, children: svgChildren(node.children) };
    return node;
  });
}

/** A line that is a heading, list item or rule on its own. */
function hasBlockSyntax(value) {
  return value.split('\n').some((l) => {
    const t = l.trim();
    return HEADING.test(t) || ORDERED.test(t) || BULLET.test(t);
  });
}

/** Keep AST atoms inside GFM cells instead of ending Markdown at each component.
 * Only table tokens containing live components/expressions are lowered here;
 * ordinary Markdown and standalone DIL blocks retain their existing paths.
 */
function mixedTables(nodes, source) {
  const endOf = node => node.end ?? (node.type === 'expr'
    ? readBalanced(source, node.pos).end : node.pos + (node.value || '').length);
  let prefix = '\u27e6DILTABLE';
  while (source.includes(prefix)) prefix += 'X';
  const startOffset = nodes[0]?.pos ?? 0;
  const atoms = [], pieces = []; let cursor = startOffset, length = 0;
  for (const node of nodes) {
    const end = endOf(node);
    if (node.type !== 'expr' && !(node.type === 'element' && node.name !== 'pre')) continue;
    const lineStart = source.lastIndexOf('\n', node.pos - 1) + 1;
    const lineEnd = source.indexOf('\n', end);
    const around = source.slice(lineStart, node.pos) + source.slice(end, lineEnd < 0 ? source.length : lineEnd);
    if (!around.includes('|')) continue;
    const before = source.slice(cursor, node.pos), marker = prefix + atoms.length + '\u27e7';
    pieces.push(before, marker); length += before.length;
    atoms.push({ node, start: length, end: length + marker.length, originalEnd: end });
    length += marker.length; cursor = end;
  }
  if (!atoms.some(({ node }) => node.type === 'expr' || (!node.literalCode && !node.literalMath))) return nodes;
  // Do not include an unfinished tag/directive after the last parsed AST node.
  const parsedEnd = nodes.length ? endOf(nodes[nodes.length - 1]) : 0;
  pieces.push(source.slice(cursor, parsedEnd));
  const masked = pieces.join('').replace(/\r/g, ' ');
  const originalOffset = offset => {
    let shift = startOffset;
    for (const atom of atoms) {
      if (offset < atom.start) break;
      if (offset < atom.end) return atom.node.pos;
      shift = atom.originalEnd - atom.end;
    }
    return offset + shift;
  };
  const maskedOffset = offset => {
    let shift = -startOffset;
    for (const atom of atoms) {
      if (atom.originalEnd > offset) break;
      shift = atom.end - atom.originalEnd;
    }
    return offset + shift;
  };
  const slots = new RegExp(prefix + '(\\d+)\u27e7', 'g');
  const restore = (value, pos) => {
    const result = []; let start = 0;
    for (const match of value.matchAll(slots)) {
      if (match.index > start) result.push({ type: 'text', value: value.slice(start, match.index), pos });
      result.push(atoms[Number(match[1])].node); start = match.index + match[0].length;
    }
    if (start < value.length) result.push({ type: 'text', value: value.slice(start), pos });
    return inlineNodes(result);
  };
  const tables = []; cursor = 0;
  for (let token of inlineMarkdown.lexer(masked)) {
    const start = masked.indexOf(token.raw, cursor);
    if (start < 0) continue;
    cursor = start + token.raw.length;
    if (token.type !== 'table') continue;
    // GFM accepts pipe-less continuation rows. A standalone DIL block is still
    // a boundary, even without a blank line between it and the preceding table.
    const boundary = nodes.find(node => node.type !== 'text'
      && node.pos >= originalOffset(start) && node.pos < originalOffset(cursor)
      && !atoms.some(atom => atom.node === node));
    let tableEnd = cursor;
    if (boundary) {
      tableEnd = maskedOffset(boundary.pos);
      token = inlineMarkdown.lexer(masked.slice(start, tableEnd)).find(item => item.type === 'table');
      if (!token) continue;
      tableEnd = start + token.raw.length;
    }
    const contained = atoms.filter(atom => atom.start >= start && atom.end <= tableEnd);
    if (!contained.some(({ node }) => node.type === 'expr' || (!node.literalCode && !node.literalMath))) continue;
    const pos = originalOffset(start), end = originalOffset(tableEnd);
    const row = (cells, header) => el('table-row', cells.map((cell, index) =>
      el('table-cell', [el('text', restore(cell.text, pos), pos)], pos,
        token.align[index] ? [attr('align', token.align[index])] : [])), pos,
      header ? [{ name: 'header', kind: 'boolean', value: true }] : []);
    const table = el('table', [row(token.header, true), ...token.rows.map(cells => row(cells, false))], pos,
      [attr('key', 'markdown-table:' + pos)]);
    table.end = end; tables.push(table);
  }
  if (!tables.length) return nodes;
  const result = []; let index = 0;
  const textPart = (node, start, end) => {
    if (end <= start) return;
    if (start === node.pos && end === endOf(node)) { result.push(node); return; }
    // Table boundaries only split prose nodes, never a component or expression.
    for (const part of parse(source.slice(start, end)).nodes) {
      result.push({ ...part, pos: part.pos + start, end: part.end == null ? undefined : part.end + start });
    }
  };
  for (const table of tables) {
    while (index < nodes.length && endOf(nodes[index]) <= table.pos) result.push(nodes[index++]);
    if (index < nodes.length && nodes[index].pos < table.pos) textPart(nodes[index], nodes[index].pos, table.pos);
    result.push(table);
    while (index < nodes.length && endOf(nodes[index]) <= table.end) index++;
    if (index < nodes.length && nodes[index].pos < table.end) {
      nodes = nodes.slice();
      const node = nodes[index], parts = parse(source.slice(table.end, endOf(node))).nodes;
      nodes.splice(index, 1, ...parts.map(part => ({ ...part, pos: part.pos + table.end, end: part.end == null ? undefined : part.end + table.end })));
    }
  }
  return result.concat(nodes.slice(index));
}

/** Preserve original Markdown runs for an optional trusted host renderer.
 * Spans stop at the last parsed token, never at EOF of an unfinished directive.
 * Runs containing evaluated expressions retain the normal inline DIL lowering.
 */
function preserveMarkdown(nodes, source, { document = true, inlineOnly = false } = {}) {
  if (inlineOnly) return lowerMarkdown(nodes, { document: false, inlineOnly: true });
  nodes = mixedTables(nodes, source);
  const out = []; let run = [];
  const flush = () => {
    if (!run.length) return;
    const first = run[0], last = run[run.length - 1];
    const value = source.slice(first.pos, last.end ?? (last.pos + (last.value || '').length));
    const block = document || hasBlockSyntax(value)
      || inlineMarkdown.lexer(value).some(token => ['table', 'code', 'blockquote'].includes(token.type));
    if (run.some(node => node.type === 'expr') || !block) out.push(...lowerMarkdown(run, { document }));
    else {
      if (value.trim()) out.push(el('markdown-fragment', [], first.pos, [attr('source', value), attr('key', 'markdown:' + first.pos)]));
    }
    run = [];
  };
  for (const node of nodes) {
    if (node.type === 'text' || node.type === 'expr' || (node.type === 'element' && (node.literalCode || node.literalMath))) run.push(node);
    else {
      flush();
      if (node.type === 'if') out.push({ ...node, branches: node.branches.map(branch => ({
        ...branch, body: preserveMarkdown(branch.body, source, { document }),
      })) });
      else if (node.type === 'each') out.push({ ...node, body: preserveMarkdown(node.body, source, { document }) });
      else if (node.type === 'element' && node.name === 'svg') out.push({ ...node, children: svgChildren(node.children) });
      else if (node.type === 'element' && !node.synthetic) out.push({
        ...node, children: preserveMarkdown(node.children, source, { document: false, inlineOnly: node.name === 'text' || node.name === 'button' }),
      });
      else out.push(node);
    }
  }
  flush(); return out;
}

module.exports = { lowerMarkdown, preserveMarkdown, inline };
