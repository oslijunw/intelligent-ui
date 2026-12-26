import { readMath } from '../vendor/dil/compiler/math.js';

// A conservative preflight, not a DIL parser: uncertain syntax always goes to
// the SDK. Literal code uses the same fence/span boundaries as the DIL parser.
export function inspectSource(source: string, renderSvgFences = false): { kind: 'markdown' | 'math' | 'dil'; offset: number } {
  let mathStart = -1;
  for (let at = 0; at < source.length;) {
    const c = source[at], next = source[at + 1];
    if (c === '$' || (c === '\\' && (next === '(' || next === '['))) {
      const math = readMath(source, at);
      if (math) {
        if (mathStart < 0) mathStart = at;
        at = math.end; continue;
      }
    }
    if (c === '\\') {
      if (/[\\`{}<>]/.test(next || '')) { at += 2; continue; }
    }
    if ((c === '`' || c === '~') && /^ {0,3}$/.test(source.slice(source.lastIndexOf('\n', at - 1) + 1, at))) {
      const fence = /^(?:`{3,}|~{3,})/.exec(source.slice(at));
      if (fence) {
        const begin = source.indexOf('\n', at + fence[0].length);
        if (begin < 0) break;
        if (renderSvgFences && /^svg\s*$/i.test(source.slice(at + fence[0].length, begin))) return { kind: 'dil', offset: at };
        const close = new RegExp('^ {0,3}' + c + '{' + fence[0].length + ',}[ \\t]*(?:\\r?\\n|$)', 'gm');
        close.lastIndex = begin + 1;
        const end = close.exec(source);
        if (!end) break;
        at = end.index + end[0].length; continue;
      }
    }
    if (c === '`') {
      const ticks = /^`+/.exec(source.slice(at))![0];
      at += ticks.length;
      while (at < source.length) {
        if (source[at] !== '`') { at++; continue; }
        const run = /^`+/.exec(source.slice(at))![0]; at += run.length;
        if (run.length === ticks.length) break;
      }
      continue;
    }
    // Same tag starts as parser.js. A trailing '<' alone cannot be a tag yet.
    if ((c === '<' && /[A-Za-z_$/]/.test(next || '')) || c === '{') return { kind: 'dil', offset: at };
    at++;
  }
  return mathStart < 0 ? { kind: 'markdown', offset: source.length } : { kind: 'math', offset: mathStart };
}
