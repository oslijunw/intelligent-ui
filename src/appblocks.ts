import scanner from '../vendor/dil/compiler/scanner.js';
import mathScanner from '../vendor/dil/compiler/math.js';
import vocabulary from '../vendor/dil/compiler/components.js';

export interface AppBlockSource {
  id: string; key: string; ref: string; order: number; title: string; icon?: string; variant: 'inline';
  html: string; complete: boolean; error?: string; start: number; end: number;
}
interface Tag { name: string; closing: boolean; selfClosing: boolean; end: number; header: string; complete: boolean }
interface Segment { generated: number; end: number; original: number; replaced: boolean }

/** HTML-like tag scanner: quotes and DIL attribute expressions can contain >. */
function tagAt(source: string, start: number): Tag | undefined {
  const match = /^<\s*(\/?)\s*([A-Za-z][\w:-]*)(?=[\s/>]|$)/.exec(source.slice(start));
  if (!match) return;
  let quote = '', cursor = start + match[0].length;
  for (; cursor < source.length; cursor++) {
    const c = source[cursor];
    if (quote) { if (c === '\\') cursor++; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') { cursor = scanner.readBalanced(source, cursor).end - 1; continue; }
    if (c === '>') break;
  }
  return { name: vocabulary.canonicalName(match[2]), closing: Boolean(match[1]), selfClosing: /\/\s*$/.test(source.slice(start, cursor)),
    end: Math.min(source.length, cursor + 1), header: source.slice(start + match[0].length, cursor), complete: cursor < source.length };
}

function skipRaw(source: string, start: number, name: string): number {
  const close = new RegExp('</\\s*' + name + '\\s*>', 'ig'); close.lastIndex = start;
  const match = close.exec(source); return match ? match.index + match[0].length : source.length;
}

/** Match the outer block without interpreting JS/CSS braces or delimiters inside HTML attributes. */
function bodyEnd(source: string, start: number) {
  let cursor = start, depth = 1, nested = false;
  while (cursor < source.length) {
    const at = source.indexOf('<', cursor); if (at < 0) break;
    if (source.startsWith('<!--', at)) { const end = source.indexOf('-->', at + 4); cursor = end < 0 ? source.length : end + 3; continue; }
    const tag = tagAt(source, at);
    if (!tag) { cursor = at + 1; continue; }
    if (!tag.complete) break;
    if (tag.name === 'AppBlock') {
      if (tag.closing) { if (--depth === 0) return { body: at, end: tag.end, complete: true, nested }; }
      else if (!tag.selfClosing) { depth++; nested = true; }
    }
    cursor = !tag.closing && /^(script|style|textarea|title)$/i.test(tag.name) ? skipRaw(source, tag.end, tag.name) : tag.end;
  }
  return { body: source.length, end: source.length, complete: false, nested };
}

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function decode(value: string) {
  return value.replace(/&(?:quot|apos|amp|lt|gt);/g, entity => ({ '&quot;': '"', '&apos;': "'", '&amp;': '&', '&lt;': '<', '&gt;': '>' })[entity]!);
}
function metadata(header: string): { values: Record<string, string>; bindings: Record<string, string>; error?: string } {
  const values: Record<string, string> = {}, bindings: Record<string, string> = {};
  const seen = new Set<string>();
  const fail = (error: string) => ({ values, bindings, error });
  let cursor = 0;
  while (cursor < header.length) {
    const match = /^\s*([\w:-]+)\s*=\s*/.exec(header.slice(cursor));
    if (!match) {
      if (!/^\s*\/?\s*$/.test(header.slice(cursor))) return fail('AppBlock metadata must use quoted strings');
      break;
    }
    const name = match[1]; if (seen.has(name)) return fail('Duplicate AppBlock attribute'); seen.add(name);
    cursor += match[0].length;
    const start = cursor;
    if (header[cursor] === '{' && ['data', 'value', 'onChange'].includes(name)) {
      const expression = scanner.readBalanced(header, cursor);
      if (!expression.ok) return fail('Incomplete AppBlock binding');
      cursor = expression.end; bindings[name] = header.slice(start, cursor);
    } else {
      const string = /^(?:"([^"]*)"|'([^']*)')/.exec(header.slice(cursor));
      if (!string) return fail('AppBlock metadata must use quoted strings');
      values[name] = decode(string[1] ?? string[2]); cursor += string[0].length;
      if (['data', 'value'].includes(name)) bindings[name] = header.slice(start, cursor);
    }
  }
  return { values, bindings };
}
function fingerprint(value: string) {
  let a = 2166136261, b = 2246822519;
  for (let i = 0; i < value.length; i++) { a = Math.imul(a ^ value.charCodeAt(i), 16777619); b = Math.imul(b ^ value.charCodeAt(i), 3266489917); }
  return `${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}-${value.length}`;
}

/** Pure source preprocessing; no DOM, evaluation or mutation of user code samples. */
export function extractAppBlocks(source: string) {
  if (!/<\s*AppBlock/i.test(source)) return { source, blocks: [] as AppBlockSource[], originalOffset: (offset: number) => offset };
  const blocks: AppBlockSource[] = [], segments: Segment[] = [], chunks: string[] = [];
  const ids = new Set<string>(); let cursor = 0, copied = 0, generated = 0;
  const append = (value: string, original: number, replaced: boolean) => {
    segments.push({ generated, end: generated + value.length, original, replaced }); chunks.push(value); generated += value.length;
  };
  while (cursor < source.length) {
    const c = source[cursor];
    const math = (c === '\\' || c === '$') && mathScanner.readMath(source, cursor);
    if (math) { cursor = math.end; continue; }
    if (c === '\\' && /[\\`{}<>]/.test(source[cursor + 1] ?? '')) { cursor += 2; continue; }
    if (c === '{') {
      // DIL terminators are not JavaScript: {/if} would be read as an unfinished regex.
      const terminator = /^\{[:/]\w+\}/.exec(source.slice(cursor));
      cursor = terminator ? cursor + terminator[0].length : scanner.readBalanced(source, cursor).end;
      continue;
    }
    if ((c === '`' || c === '~') && /^ {0,3}$/.test(source.slice(source.lastIndexOf('\n', cursor - 1) + 1, cursor))) {
      const fence = /^(?:`{3,}|~{3,})/.exec(source.slice(cursor));
      if (fence) {
        const begin = source.indexOf('\n', cursor + fence[0].length);
        if (begin < 0) { cursor = source.length; continue; }
        const close = new RegExp('^ {0,3}' + c + '{' + fence[0].length + ',}[ \\t]*(?:\\r?\\n|$)', 'gm'); close.lastIndex = begin + 1;
        const end = close.exec(source); cursor = end ? end.index + end[0].length : source.length; continue;
      }
    }
    if (c === '`') {
      const ticks = /^`+/.exec(source.slice(cursor))![0]; let end = cursor + ticks.length;
      while (end < source.length) {
        if (source[end] !== '`') { end++; continue; }
        const run = /^`+/.exec(source.slice(end))![0]; end += run.length;
        if (run.length === ticks.length) break;
      }
      cursor = end; continue;
    }
    if (source.startsWith('<!--', cursor)) { const end = source.indexOf('-->', cursor + 4); cursor = end < 0 ? source.length : end + 3; continue; }
    if (c !== '<') { cursor++; continue; }
    const tag = tagAt(source, cursor);
    if (!tag || tag.closing || tag.name !== 'AppBlock') {
      if (source.slice(cursor).length > 1 && '<appblock'.startsWith(source.slice(cursor).toLowerCase())) {
        append(source.slice(copied, cursor), copied, false); copied = source.length; break;
      }
      cursor = tag ? !tag.closing && /^(code|pre|code-block|script|style|textarea)$/i.test(tag.name) ? skipRaw(source, tag.end, tag.name) : tag.end : cursor + 1;
      continue;
    }
    const end = tag.complete && !tag.selfClosing ? bodyEnd(source, tag.end)
      : { body: tag.end, end: tag.end, complete: tag.complete, nested: false };
    const meta = metadata(tag.header), order = blocks.length;
    const id = meta.values.app_block_id || `block-${order + 1}`;
    const duplicate = ids.has(id); ids.add(id);
    const error = meta.error || (duplicate ? 'Duplicate AppBlock id' : end.nested ? 'Nested AppBlocks are unsupported'
      : !/^[A-Za-z0-9_.:-]{1,100}$/.test(id) ? 'Invalid AppBlock id' : meta.values.variant && meta.values.variant !== 'inline' ? 'Only inline AppBlocks are supported' : undefined);
    const raw = source.slice(cursor, end.end);
    const identitySource = raw.replace(/^<\s*appblock\b/i, '<AppBlock').replace(/<\/\s*appblock\s*>$/i, '</AppBlock>');
    const complete = tag.complete && end.complete;
    const block: AppBlockSource = { id, order, key: `appblock:${id}:${duplicate ? order : 0}`, ref: `${id}:${duplicate ? `duplicate-${order}:` : ''}${complete ? fingerprint(identitySource) : 'pending'}`,
      title: (meta.values.title || '交互内容').slice(0, 200), icon: meta.values.icon, variant: 'inline',
      html: source.slice(tag.end, end.body), complete,
      error: error || (tag.selfClosing ? 'AppBlock requires HTML content' : undefined), start: cursor, end: end.end };
    blocks.push(block);
    append(source.slice(copied, cursor), copied, false);
    const bindings = Object.entries(meta.bindings).map(([name, value]) => ` ${name}=${value}`).join('');
    const placeholder = `<AppBlock key="${escape(block.key)}" ref="${escape(block.ref)}" title="${escape(block.title)}"${bindings}><text>${escape(block.title).replace(/[{}]/g, '\\$&')}</text></AppBlock>`;
    append(placeholder + '\n'.repeat((raw.match(/\n/g) ?? []).length), cursor, true);
    cursor = copied = end.end;
  }
  append(source.slice(copied), copied, false);
  return { source: chunks.join(''), blocks, originalOffset(offset: number) {
    const segment = segments.find(s => offset >= s.generated && offset < s.end) ?? segments.at(-1);
    return segment ? segment.original + (segment.replaced ? 0 : Math.max(0, offset - segment.generated)) : offset;
  } };
}
