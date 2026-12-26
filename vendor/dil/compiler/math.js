'use strict';

/** Shared by the DIL parser and AppBlock extraction. Never evaluates TeX. */
function readMath(source, start) {
  const rest = source.slice(start);
  let open, close, display = false;
  if (rest.startsWith('\\(')) { open = '\\('; close = '\\)'; }
  else if (rest.startsWith('\\[')) { open = '\\['; close = '\\]'; display = true; }
  else if (rest.startsWith('$$')) { open = close = '$$'; display = true; }
  else if (rest[0] === '$' && !/\s|\$/.test(rest[1] || ' ') && !/[\w$]/.test(source[start - 1] || '')) { open = close = '$'; }
  else return null;
  // JSONPath roots are literal data, including paths with underscores. Do not
  // pair their dollar sign with another path or a later formula on the line.
  if (open === '$' && /^\$(?:\.(?:[A-Za-z_$*]|\.)|\[\s*["'])/.test(rest)) return null;
  let slashes = 0;
  for (let i = start - 1; i >= 0 && source[i] === '\\'; i--) slashes++;
  if (slashes % 2) return null;

  const begin = start + open.length;
  // An unfinished formula must not consume the next paragraph or DIL block.
  const boundary = display ? /\n\s*\n|\n(?=[ \t]*(?:<\/?[A-Za-z]|\{[@#/]))/ : /\r?\n/;
  const stop = boundary.exec(source.slice(begin));
  const limit = stop ? begin + stop.index : source.length;
  for (let cursor = begin; cursor < limit; cursor++) {
    if (!source.startsWith(close, cursor)) continue;
    let escaped = 0;
    for (let i = cursor - 1; i >= begin && source[i] === '\\'; i--) escaped++;
    if (escaped % 2) continue;
    if (open === '$' && (/\s/.test(source[cursor - 1] || ' ') || /[\d$]/.test(source[cursor + 1] || ''))) continue;
    const end = cursor + close.length;
    return { tex: source.slice(begin, cursor), raw: source.slice(start, end), end, display, complete: true };
  }
  // Ordinary currency is literal prose. An unfinished explicit math delimiter
  // (or a dollar expression containing math syntax) is already opaque to DIL.
  if (open === '$') {
    // Braces in a following component's attributes are not evidence of TeX.
    // Only inspect the text before markup when deciding whether an ambiguous,
    // unclosed dollar span is math. Explicit/complete formulas stay opaque.
    const candidate = source.slice(begin, limit).split(/<\/?[A-Za-z_$][\w$.-]*(?=[\s/>])/)[0];
    if (!/(?:\\[A-Za-z]|[_{}^])/.test(candidate)) return null;
  }
  return { tex: source.slice(begin, limit), raw: source.slice(start, limit), end: limit, display, complete: false };
}

module.exports = { readMath };
