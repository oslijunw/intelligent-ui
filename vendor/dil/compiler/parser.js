'use strict';
/**
 * DIL parser: source → AST, with recovery diagnostics.
 *
 *   markdown prose          → { type:'text' }
 *   {@body stmt}            → { type:'stmt' }      hoisted into the render function
 *   {expr}                  → { type:'expr' }
 *   {#if}…{:else if}…{/if}  → { type:'if', branches }
 *   {#each xs as x}…{/each} → { type:'each', list, item, body }
 *   <tag attr=…>…</tag>     → { type:'element', name, attrs, children, pos, end, closed }
 *
 * Malformed input is the *normal* case: the source arrives a few dozen bytes at a time
 * and almost every intermediate state is invalid. Every failure is recorded as a
 * diagnostic and parsing continues with a best-effort AST — this function never throws.
 */
const { lineCol, readBalanced, splitEachClause } = require('./scanner');
const { readMath } = require('./math');
const { parseExpressionAt } = require('acorn');
const { createNameResolver } = require('./components');

const TAG_NAME = /^[A-Za-z_$][\w$]*(?:[-.][A-Za-z_$][\w$]*)*/;
const ATTR_NAME = /^[A-Za-z_$][\w$:-]*/;
const BLOCK_OPEN = new Set(['if', 'each']);
const HTML_VOID = new Set(['br', 'hr', 'img', 'input', 'wbr']);
// Omitted HTML ends that can be decided from a sibling or a closing parent.
// Never auto-close ordinary DIL layout containers or raw code.
const HTML_END = new Map([
  ['option', ['option', 'optgroup', '/optgroup', '/select']],
  ['optgroup', ['optgroup', '/select']],
  ['li', ['li', '/ul', '/ol']],
  ['dt', ['dt', 'dd', '/dl']], ['dd', ['dt', 'dd', '/dl']],
  ['thead', ['tbody', 'tfoot', '/table']], ['tbody', ['tbody', 'tfoot', '/table']],
  ['tfoot', ['/table']], ['tr', ['tr', 'tbody', 'tfoot', '/thead', '/tbody', '/tfoot', '/table']],
]);
const cellEnd = ['th', 'td', 'tr', 'tbody', 'tfoot', '/tr', '/thead', '/tbody', '/tfoot', '/table'];
HTML_END.set('td', cellEnd);
HTML_END.set('th', cellEnd);
const SVG_ELEMENTS = new Set(['svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'path', 'polyline', 'polygon', 'text', 'svg-text', 'tspan']);
/**
 * Elements whose content is literal text, never DIL. Code samples are full of `{`,
 * `}`, `<` and `:=` — parsed as DIL they become broken JavaScript and the whole
 * program fails to evaluate (`<code>for i := 0; …{ wg.Add(1) }</code>`).
 */
const RAW_TEXT = new Set(['code', 'pre', 'code-block']);

class Diagnostics {
  constructor(src) {
    this.src = src;
    this.items = [];
    this.seen = new Set();
  }

  add(code, index, extra = {}) {
    const { line, column } = lineCol(this.src, index);
    const key = `${code}:${line}:${column}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.items.push({ code, line, column, ...extra });
  }

  /** `clean`, or `code×n` pairs — the one-line form the UI shows. */
  summary() {
    if (!this.items.length) return 'clean';
    const counts = new Map();
    for (const d of this.items) counts.set(d.code, (counts.get(d.code) || 0) + 1);
    return [...counts.entries()].map(([k, v]) => `${k}×${v}`).join(' ');
  }
}

function parse(src, options = {}) {
  const diag = new Diagnostics(src);
  const ctx = { src, i: options.startOffset || 0, diag, tags: [], resolveName: createNameResolver(options.componentNames),
    renderSvgFences: options.renderSvgFences === true, literalSvg: options.literalSvg === true };
  const result = parseNodes(ctx, null);
  return { nodes: mergeText(result.nodes), diagnostics: diag.items, diagnosticSummary: diag.summary() };
}

/** Static SVG fences reuse the existing SVG vocabulary, never the DIL evaluator. */
function svgFence(value, offset) {
  const parsed = parse(value, { literalSvg: true });
  const roots = parsed.nodes.filter(node => node.type !== 'text' || node.value.trim());
  const supported = node => node.type === 'text' || (node.type === 'element' && node.closed
    && SVG_ELEMENTS.has(node.name) && node.attrs.every(attr => attr.kind === 'string') && node.children.every(supported));
  if (parsed.diagnostics.length || roots.length !== 1 || roots[0].name !== 'svg' || !supported(roots[0])) return null;
  const shift = node => {
    node.pos += offset;
    if (node.end != null) node.end += offset;
    for (const attr of node.attrs || []) if (attr.pos != null) attr.pos += offset;
    for (const child of node.children || []) shift(child);
  };
  const root = roots[0]; shift(root); root.fencedSvgSource = value;
  return root;
}

/**
 * Parse a run of siblings. Stops at EOF, at `</closeTag>`, or at a `{:…}` / `{/…}`
 * terminator, which is returned to the enclosing block to interpret.
 */
function parseNodes(ctx, closeTag) {
  const { src } = ctx;
  const nodes = [];
  let textStart = -1;

  const flushText = (end) => {
    if (textStart < 0) return;
    const raw = src.slice(textStart, end);
    if (raw.length) nodes.push({ type: 'text', value: decodeEntities(raw), pos: textStart, end });
    textStart = -1;
  };

  while (ctx.i < src.length) {
    const c = src[ctx.i];
    const next = src[ctx.i + 1];

    if (c === '<' && src.startsWith('<!--', ctx.i)) {
      const pos = ctx.i;
      flushText(ctx.i);
      const end = src.indexOf('-->', ctx.i + 4);
      if (end < 0) ctx.diag.add(ctx.literalSvg ? 'unterminated_svg_comment' : 'unterminated_comment', ctx.i, { action: 'deferred' });
      ctx.i = end < 0 ? src.length : end + 3;
      if (!ctx.literalSvg) nodes.push({ type: 'comment', pos, end: ctx.i });
      continue;
    }
    if (ctx.literalSvg && c !== '<') {
      if (textStart < 0) textStart = ctx.i;
      ctx.i++;
      continue;
    }

    // Literal Markdown code blocks share the same document parser, but their
    // content is never treated as DIL or JavaScript expressions.
    if ((ctx.i === 0 || src[ctx.i - 1] === '\n') && /^ {0,3}(`{3,}|~{3,})/.test(src.slice(ctx.i))) {
      const head = /^ {0,3}(`{3,}|~{3,})([^\n]*)\n/.exec(src.slice(ctx.i));
      flushText(ctx.i);
      if (!head) { ctx.diag.add('unterminated_code_fence', ctx.i, { action: 'deferred' }); ctx.i = src.length; continue; }
      const begin = ctx.i + head[0].length;
      const closing = new RegExp('^ {0,3}' + head[1][0] + '{' + head[1].length + ',}[ \\t]*(?:\\r?\\n|$)', 'gm');
      closing.lastIndex = begin;
      const match = closing.exec(src);
      const end = match ? match.index : src.length;
      const value = src.slice(begin, end).replace(/\r?\n$/, '');
      const svg = ctx.renderSvgFences && match && /^svg$/i.test(head[2].trim()) ? svgFence(value, begin) : null;
      nodes.push(svg || { type: 'element', name: 'pre', attrs: [], children: [{ type: 'text', value, raw: true, pos: begin }], pos: ctx.i, end: match ? match.index + match[0].length : src.length, closed: true, literalCode: true });
      ctx.i = match ? match.index + match[0].length : src.length;
      continue;
    }

    const math = (c === '\\' || c === '$') && readMath(src, ctx.i);
    if (math) {
      flushText(ctx.i);
      nodes.push({ type: 'element', name: 'math', pos: ctx.i, end: math.end,
        closed: true, inline: !math.display, literalMath: math.raw, children: [],
        attrs: [{ name: 'tex', kind: 'string', value: math.tex },
          { name: 'source', kind: 'string', value: math.raw },
          { name: 'display', kind: 'expr', value: String(math.display) },
          { name: 'pending', kind: 'expr', value: String(!math.complete) }] });
      if (!math.complete) ctx.diag.add('unterminated_math', ctx.i, { action: 'deferred' });
      ctx.i = math.end;
      continue;
    }

    // Markdown escapes and code spans take precedence over DIL. An open span
    // already owns the remainder of the stream, so braces/tags cannot execute
    // while its closing backticks have not arrived yet.
    if (c === '\\' && /[\\`{}<>]/.test(next || '')) {
      flushText(ctx.i);
      nodes.push({ type: 'text', value: next, pos: ctx.i, end: ctx.i + 2, raw: true });
      ctx.i += 2;
      continue;
    }
    if (c === '`') {
      flushText(ctx.i);
      const delimiter = /^`+/.exec(src.slice(ctx.i))[0];
      const begin = ctx.i + delimiter.length;
      let close = -1;
      for (let cursor = begin; cursor < src.length; cursor++) {
        if (src[cursor] !== '`') continue;
        const run = /^`+/.exec(src.slice(cursor))[0];
        if (run.length === delimiter.length) { close = cursor; break; }
        cursor += run.length - 1;
      }
      let value = src.slice(begin, close < 0 ? src.length : close).replace(/\r?\n/g, ' ');
      if (/^ .* $/.test(value) && /[^ ]/.test(value)) value = value.slice(1, -1);
      if (value) nodes.push({ type: 'element', name: 'code', attrs: [], children: [{ type: 'text', value, raw: true, pos: begin }], pos: ctx.i, end: close < 0 ? src.length : close + delimiter.length, closed: true, inline: true, literalCode: true });
      ctx.i = close < 0 ? src.length : close + delimiter.length;
      continue;
    }

    if (c === '<' && next === undefined) {
      flushText(ctx.i);
      ctx.diag.add('unterminated_tag', ctx.i, { action: 'deferred' });
      ctx.i++;
      continue;
    }

    if (c === '<' && HTML_END.has(closeTag)) {
      const boundary = /^<(\/?[a-z]+)(?=[\s/>])/i.exec(src.slice(ctx.i))?.[1].toLowerCase();
      if (boundary && HTML_END.get(closeTag).includes(boundary)
          && (!boundary.startsWith('/') || ctx.tags.includes(boundary.slice(1)))) {
        flushText(ctx.i);
        return { nodes, terminator: 'implicit_close', name: closeTag, length: 0 };
      }
    }

    if (c === '<' && next === '/') {
      // Accept optional closing tags without accidentally closing their parent.
      const emptyClose = /^<\/([a-z]+)\s*>/i.exec(src.slice(ctx.i));
      if (emptyClose && HTML_VOID.has(emptyClose[1].toLowerCase())) {
        flushText(ctx.i); ctx.i += emptyClose[0].length; continue;
      }
    }

    if (c === '<' && next === '/') {
      const closing = readClosingTag(ctx, closeTag);
      if (closing) {
        flushText(closing.at);
        if (closing.ignored) continue;
        return { nodes, ...closing };
      }
    }

    // JSX comments are markup boundaries, not {/each} terminators. Never
    // evaluate the contents of an unfinished comment as the stream grows.
    if (c === '{' && /^\{\s*\/\*/.test(src.slice(ctx.i))) {
      const pos = ctx.i;
      const stop = src.indexOf('*/', src.indexOf('/*', pos) + 2);
      const close = stop < 0 ? null : /^\s*\}/.exec(src.slice(stop + 2));
      if (close || stop < 0 || !src.slice(stop + 2).trim()) {
        flushText(pos);
        ctx.i = close ? stop + 2 + close[0].length : src.length;
        if (!close) ctx.diag.add('unterminated_comment', pos, { action: 'deferred' });
        // Keep separate Markdown runs from copying the original comment back.
        const prev = nodes[nodes.length - 1];
        if (!closeTag || (prev && (prev.type === 'text' && prev.value.trim() || prev.literalCode || prev.literalMath))) {
          nodes.push({ type: 'comment', pos, end: ctx.i });
        }
        continue;
      }
    }

    if (c === '{' && (next === ':' || next === '/')) {
      flushText(ctx.i);
      const term = readTerminator(ctx);
      if (term) return { nodes, ...term };
      continue;
    }

    if (c === '{' && next === '@') {
      flushText(ctx.i);
      const stmt = readAppDirective(ctx);
      if (stmt) nodes.push(stmt);
      continue;
    }

    if (c === '{' && next === '#') {
      flushText(ctx.i);
      const block = readBlock(ctx, closeTag);
      if (block) nodes.push(block);
      continue;
    }

    if (c === '<' && /[A-Za-z_$]/.test(next || '')) {
      flushText(ctx.i);
      const el = parseElement(ctx);
      if (el) nodes.push(el);
      continue;
    }

    if (c === '{') {
      flushText(ctx.i);
      const pos = ctx.i;
      const braced = readBalanced(src, pos);
      if (!braced.ok) ctx.diag.add('unterminated_braced_value', pos, { action: 'recovered_parse' });
      const code = braced.inner.trim();
      nodes.push({ type: 'expr', code, pos, end: braced.end,
        source: src.slice(pos, braced.end), complete: braced.ok });
      ctx.i = braced.end;
      continue;
    }

    // plain text, including a `<` that does not start a tag ("a < b")
    if (textStart < 0) textStart = ctx.i;
    ctx.i++;
  }

  flushText(src.length);
  if (closeTag) ctx.diag.add('unclosed_block', src.length, { directive: closeTag, action: 'recovered_parse' });
  return { nodes, terminator: null };
}

/** Leave a matching/ancestor close for its owning element; drop stray closes. */
function readClosingTag(ctx, closeTag) {
  const { src } = ctx;
  const m = TAG_NAME.exec(src.slice(ctx.i + 2));
  if (!m) return null;
  const at = ctx.i;
  const gt = src.indexOf('>', at + 2 + m[0].length);
  if (gt < 0) {
    ctx.diag.add('unterminated_tag', at, { tag: m[0] });
    ctx.i = src.length;
    return { at, terminator: null };
  }
  const name = ctx.resolveName(m[0]);
  const matching = ctx.tags.slice().reverse().find(tag => tag.toLowerCase() === name.toLowerCase());
  if (name.toLowerCase() !== closeTag?.toLowerCase()) {
    ctx.diag.add('mismatched_tag', at, { expected: closeTag, found: m[0], action: 'recovered_parse' });
    if (!matching) {
      ctx.i = gt + 1;
      return { at, ignored: true };
    }
  }
  // Distinct from {/if} and {/each}. An unterminated directive must unwind
  // without consuming its parent's closing tag or advancing by an undefined length.
  return { at, terminator: 'tag_close', name: matching || name, length: gt + 1 - at };
}

/**
 * `{:else}`, `{:else if expr}`, `{/if}`, `{/each}`. The cursor is left *on* the
 * terminator — the enclosing block advances past it by `length`. A malformed
 * terminator is consumed one character at a time and parsing continues.
 */
function readTerminator(ctx) {
  const { src } = ctx;
  const kind = src[ctx.i + 1] === ':' ? 'else' : 'close';
  const simple = /^\{[:/](\w+)\}/.exec(src.slice(ctx.i));
  if (simple) return { terminator: kind, name: simple[1], length: simple[0].length };

  if (kind === 'else' && /^\{:else\s+if\s/.test(src.slice(ctx.i, ctx.i + 16))) {
    const braced = readBalanced(src, ctx.i);
    if (!braced.ok) ctx.diag.add('unterminated_braced_value', ctx.i, { directive: 'if', action: 'recovered_parse' });
    const cond = braced.inner.replace(/^:else\s+if\s+/, '').trim() || 'false';
    return { terminator: 'else', name: 'else', cond, length: braced.end - ctx.i };
  }

  ctx.diag.add('malformed_terminator', ctx.i, { action: 'recovered_parse' });
  ctx.i += 1;
  return null;
}

/** A balanced region that spans another `{@` or a tag line has eaten too much. */
function runsIntoNextDirective(inner) {
  return /\n\s*(\{@|<[A-Za-z])/.test(inner);
}

/** `{@body …}` — one or more statements hoisted into the render function. */
function readAppDirective(ctx) {
  const { src } = ctx;
  const pos = ctx.i;
  let braced = readBalanced(src, pos);
  // A partial script block or memo must not be reinterpreted as visible Markdown
  // or as separate directives while the factory body is still arriving.
  if (!braced.ok && /^\{@body(?:[ \t]*\r?\n|\s+(?:const|let|var)\s+[\w$]+\s*=\s*DIL\.useMemo\s*\()/.test(src.slice(pos))
      && !runsIntoNextDirective(braced.inner)) {
    ctx.diag.add('unterminated_braced_value', pos, { directive: 'body', action: 'deferred' });
    ctx.i = src.length;
    return null;
  }
  if (!braced.ok || runsIntoNextDirective(braced.inner)) {
    // Unterminated. If the model just dropped the closing `}` (`{@body const T = {a:{…}}`
    // then a newline), the balanced scan swallows the rest of the document. A directive
    // is one line, so close it at the end of the line it started on.
    const eol = src.indexOf('\n', pos);
    if (eol < 0) {
      // the directive is still being streamed: `{@body co` is not a statement yet
      ctx.diag.add('unterminated_braced_value', pos, { directive: 'body', action: 'deferred' });
      ctx.i = src.length;
      return null;
    }
    ctx.diag.add('unterminated_braced_value', pos, { directive: 'body', action: 'recovered_parse' });
    braced = { inner: src.slice(pos + 1, eol), end: eol, ok: false };
  }
  ctx.i = braced.end;
  const m = /^\s*([A-Za-z_$][\w$]*)\s*([\s\S]*)$/.exec(braced.inner.slice(1));
  if (!m) {
    ctx.diag.add('empty_app_directive', pos, { action: 'recovered_parse' });
    return null;
  }
  const codePos = pos + 1 + braced.inner.length - m[2].length;
  return { type: 'stmt', name: m[1], code: m[2].trim(), pos, codePos };
}

function readBlock(ctx, closeTag) {
  const { src } = ctx;
  const pos = ctx.i;
  const braced = readBalanced(src, pos);
  if (!braced.ok) ctx.diag.add('unterminated_braced_value', pos, { action: 'recovered_parse' });
  ctx.i = braced.end;
  const m = /^([A-Za-z_$][\w$]*)\s*([\s\S]*)$/.exec(braced.inner.slice(1).trim());
  if (!m || !BLOCK_OPEN.has(m[1])) {
    ctx.diag.add('unknown_block', pos, { action: 'dropped', directive: m ? m[1] : '' });
    return null;
  }
  return m[1] === 'if' ? readIf(ctx, closeTag, pos, m[2].trim()) : readEach(ctx, closeTag, pos, m[2].trim());
}

function readIf(ctx, closeTag, pos, firstCond) {
  const node = { type: 'if', pos, branches: [] };
  let cond = firstCond;
  for (;;) {
    const branch = parseNodes(ctx, closeTag);
    node.branches.push({ cond, body: mergeText(branch.nodes) });
    if (branch.terminator === 'else') {
      ctx.i += branch.length;
      cond = branch.cond != null ? branch.cond : null; // `{:else}` has no condition
      continue;
    }
    closeBlock(ctx, branch, 'if', pos);
    return node;
  }
}

function readEach(ctx, closeTag, pos, head) {
  const parts = splitEachClause(head);
  if (!parts) ctx.diag.add('malformed_each', pos, { action: 'recovered_parse' });
  const body = parseNodes(ctx, closeTag);
  closeBlock(ctx, body, 'each', pos);
  return {
    type: 'each',
    pos,
    list: parts ? parts.list : '[]',
    item: parts ? parts.item : 'item',
    body: mergeText(body.nodes),
  };
}

function closeBlock(ctx, result, directive, pos) {
  if (result.terminator === 'close') {
    ctx.i += result.length;
    if (result.name !== directive) {
      ctx.diag.add('mismatched_block_close', pos, { expected: directive, found: result.name, action: 'recovered_parse' });
    }
  } else {
    ctx.diag.add('unclosed_block', pos, { directive, action: 'recovered_parse' });
  }
}

function parseElement(ctx) {
  const { src } = ctx;
  const pos = ctx.i;
  const nameMatch = TAG_NAME.exec(src.slice(pos + 1));
  if (!nameMatch) { ctx.i++; return null; }
  const rawName = nameMatch[0], name = ctx.resolveName(rawName);
  const { attrs, end, selfClosing, open, invalid } = readAttributes(ctx, name, pos + 1 + rawName.length);
  if (invalid) { ctx.i = end; return null; }

  if (!open && !selfClosing) {
    ctx.diag.add('unterminated_tag', pos, { tag: name, action: 'recovered_parse' });
    ctx.i = src.length;
    return { type: 'element', name, attrs, children: [], pos, end: src.length, closed: false };
  }

  ctx.i = end;
  if (selfClosing || HTML_VOID.has(name)) return { type: 'element', name, attrs, children: [], pos, end, closed: true };

  if (RAW_TEXT.has(name)) return readRawText(ctx, name, attrs, pos);

  ctx.tags.push(name);
  const inner = parseNodes(ctx, name);
  ctx.tags.pop();
  const closed = (inner.terminator === 'tag_close' || inner.terminator === 'implicit_close') && inner.name === name;
  if (closed) ctx.i += inner.length;
  if (!closed) ctx.diag.add('unclosed_tag', pos, { tag: name, action: 'recovered_parse' });
  return { type: 'element', name, attrs, children: mergeText(inner.nodes), pos, end: ctx.i, closed };
}

/** Everything up to `</name>` is one text node (entities decoded). */
function readRawText(ctx, name, attrs, pos) {
  const { src } = ctx;
  const closing = new RegExp('</' + name + '\\s*>', 'ig'); closing.lastIndex = ctx.i;
  const match = closing.exec(src);
  const end = match ? match.index : src.length;
  const value = decodeEntities(src.slice(ctx.i, end));
  const children = value ? [{ type: 'text', value, pos: ctx.i, raw: true }] : [];
  if (!match) {
    ctx.diag.add('unclosed_tag', pos, { tag: name, action: 'recovered_parse' });
    ctx.i = src.length;
    return { type: 'element', name, attrs, children, pos, end: src.length, closed: false };
  }
  ctx.i = match.index + match[0].length;
  return { type: 'element', name, attrs, children, pos, end: ctx.i, closed: true };
}

/**
 * Attribute forms: `name="str"`, `name={expr}`, `name=raw`, bare `name` (true).
 * Returns at `>` / `/>`, or at EOF with neither flag set.
 */
function readAttributes(ctx, tag, i) {
  const { src } = ctx;
  const attrs = [];
  const skipWs = (j) => j + /^\s*/.exec(src.slice(j))[0].length;

  while (i < src.length) {
    i = skipWs(i);
    if (src.startsWith('/>', i)) return { attrs, end: i + 2, selfClosing: true, open: false };
    if (src[i] === '>') return { attrs, end: i + 1, selfClosing: false, open: true };
    if (i >= src.length) break;

    const am = ATTR_NAME.exec(src.slice(i));
    if (!am) {
      ctx.diag.add('malformed_attribute', i, { tag, action: 'recovered_parse' });
      i++;
      continue;
    }
    const name = am[0];
    const afterName = skipWs(i + name.length);
    if (src[afterName] !== '=') {
      attrs.push({ name, kind: 'boolean', value: true, pos: i });
      i = afterName;
      continue;
    }

    const j = skipWs(afterName + 1);
    const q = src[j];
    if (q === '"' || q === "'") {
      let k = j + 1;
      let value = '';
      while (k < src.length && src[k] !== q) {
        if (src[k] === '\\') { value += src[k] + (src[k + 1] || ''); k += 2; continue; }
        value += src[k++];
      }
      if (k >= src.length) ctx.diag.add('unterminated_string', j, { tag, action: 'recovered_parse' });
      attrs.push({ name, kind: 'string', value, pos: j });
      i = Math.min(k + 1, src.length);
    } else if (q === '{') {
      // A generated callback sometimes ends in a stray quote instead of }.
      // Stop before it starts a string that would consume the next buttons.
      // The scanner skips JS strings/comments and Acorn must accept the
      // entire callback before the quote, with no partial or invented code.
      const stop = /^on[A-Z]/.test(name) ? (text, offset) => {
        if (text[offset] !== ')' && text[offset] !== '}') return 0;
        if (!/^["']\s*\/?>/.test(text.slice(offset + 1))) return 0;
        const value = text.slice(j + 1, offset + 1).trimStart();
        try {
          const expr = parseExpressionAt(value, 0, { ecmaVersion: 2022 });
          if (expr.end === value.length && ['ArrowFunctionExpression', 'FunctionExpression'].includes(expr.type)) return offset + 2;
        } catch { /* The quote may start a legitimate string argument. */ }
        return 0;
      } : undefined;
      let braced = readBalanced(src, j, '{', '}', stop);
      if (braced.stopped) {
        braced = { inner: src.slice(j + 1, braced.end - 1), end: braced.end, ok: true };
        ctx.diag.add('missing_attribute_brace', j, { tag, action: 'recovered_parse' });
      }
      if (!braced.ok) {
        // A complete callback can be followed by another attribute even when the
        // model omitted the outer `}`. Recover only a syntactically complete JS
        // expression at an unambiguous attribute/tag boundary, never by counting
        // braces inside strings or by inventing a missing callback body.
        try {
          const expression = parseExpressionAt(src, j + 1, { ecmaVersion: 2022 });
          const tail = src.slice(expression.end);
          if (/^(?:\s+[A-Za-z_$][\w$:-]*\s*=|\s*\/?>)/.test(tail)) {
            braced = { inner: src.slice(j + 1, expression.end), end: expression.end, ok: true };
            ctx.diag.add('missing_attribute_brace', j, { tag, action: 'recovered_parse' });
          }
        } catch { /* Incomplete or invalid JS keeps the normal streaming fallback. */ }
        if (!braced.ok) {
          // If the callback itself is incomplete, do not fabricate its logic.
          // Drop only the damaged element at a lexically known close and let
          // subsequent siblings render. Ambiguous unfinished strings stay deferred.
          const stopped = readBalanced(src, j, '{', '}', (text, offset) => {
            if (text.startsWith('/>', offset) && /^(?:\s|<|$)/.test(text.slice(offset + 2))) return offset + 2;
            if (text.startsWith(`</${tag}`, offset)) {
              const closing = /^<\/[A-Za-z_$][\w$.-]*\s*>/.exec(text.slice(offset));
              if (closing && closing[0].replace(/\s*>$/, '>') === `</${tag}>`) return offset + closing[0].length;
            }
            return 0;
          });
          if (stopped.stopped) {
            ctx.diag.add('invalid_attribute_element', j, { tag, action: 'dropped' });
            return { attrs: [], end: stopped.end, selfClosing: false, open: false, invalid: true };
          }
          ctx.diag.add('unterminated_braced_value', j, { tag, action: 'recovered_parse' });
        }
      }
      attrs.push({ name, kind: 'expr', value: braced.inner.trim(), pos: j });
      i = braced.end;
    } else {
      const raw = (/^[^\s/>]+/.exec(src.slice(j)) || [''])[0];
      // HTML option identifiers are plain strings. Typed values still use {expr}.
      const literal = (tag === 'option' || tag === 'optgroup') && (name === 'value' || name === 'label');
      attrs.push({ name, kind: literal ? 'string' : 'raw', value: raw, pos: j });
      i = j + raw.length;
    }
  }
  return { attrs, end: src.length, selfClosing: false, open: false };
}

/**
 * Text is JSX-like, so models sometimes escape it as HTML (`Usage &amp; Billing`).
 * Decode the common entities; the renderer only ever sets text, never HTML, so the
 * decoded characters are safe.
 */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', '#39': "'" };
function decodeEntities(s) {
  return s.indexOf('&') < 0 ? s : s.replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, k) => ENTITIES[k]);
}

/**
 * Merge adjacent text runs (one constant per run, like the real compiler) and drop
 * layout whitespace between elements — whitespace-only runs that span a newline.
 */
function mergeText(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && /^\s*$/.test(n.value) && n.value.includes('\n')) continue;
    const prev = out[out.length - 1];
    if (n.type === 'text' && prev && prev.type === 'text') { prev.value += n.value; prev.end = n.end; }
    else out.push(n);
  }
  return out;
}

module.exports = { parse };
