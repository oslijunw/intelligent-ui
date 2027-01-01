'use strict';
/**
 * What the compiler does to each `{@body …}` statement before hoisting it into the
 * render function — matching the captured artifact:
 *
 *   const [tab,setTab] = DIL.useState("overview")
 *     → const [tab,setTab] = DIL.useState("overview",{key:"tab"})
 *   const n = period==="7"?7:12
 *     → const n = __dilSafe(()=>(period==="7"?7:12),undefined)
 *
 * The state variable's name becomes its *semantic key*: the address under which the
 * value is reported to `/dil/view_state` and fed back to the model next turn. Plain
 * declarations get the same per-expression guard as the tree, so one bad derived
 * value degrades to `undefined` instead of killing the render.
 */
const { readBalanced, topLevelIndex } = require('./scanner');
const { parse } = require('acorn');

const USE_STATE_DECL = /^(const|let|var)\s+\[\s*([A-Za-z_$][\w$]*)\s*(?:,\s*[A-Za-z_$][\w$]*\s*)?\]\s*=\s*DIL\.useState\s*\(/;
const PLAIN_DECL = /^(const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*/;

// Previously ignored directives inside layout nodes must not turn arbitrary
// statements (return, assignments, etc.) into document-level operations.
function declarationIssue(code, local) {
  let body;
  try { body = parse(code, { ecmaVersion: 2022 }).body; }
  catch { return 'invalid_statement'; }
  if (body.length !== 1 || !['VariableDeclaration', 'FunctionDeclaration'].includes(body[0].type)) {
    return 'unsupported_statement_scope';
  }
  // Conditional and repeated hooks have no stable state slot. Detect actual
  // references in the syntax tree, not the same words inside a string/comment.
  if (local && hasHook(body[0])) return 'scoped_hook';
}

function hasHook(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'MemberExpression' && node.object.name === 'DIL'
      && /^use[A-Z]/.test(node.computed ? node.property.value : node.property.name)) return true;
  return Object.values(node).some(hasHook);
}

// A function declaration has no trailing semicolon. Keep the following memo
// or derived value in its own guard, including when JS inserts the semicolon.
function statementParts(code) {
  try {
    const { body } = parse(code, { ecmaVersion: 2022, allowReturnOutsideFunction: true });
    return body.filter(node => node.type !== 'EmptyStatement').flatMap(node => {
      if (node.type === 'VariableDeclaration' && node.declarations.length > 1) {
        // Split only actual declarators. Commas inside a callback, a pattern or
        // an initializer do not create a new declaration or change its order.
        return node.declarations.map((part, i) => ({
          code: node.kind + ' ' + code.slice(part.start, part.end),
          start: i ? part.start : node.start,
        }));
      }
      return [{code: code.slice(node.start, node.end).replace(/;$/, '').trimEnd(), start: node.start}];
    });
  } catch {
    // Incomplete or malformed input can still have valid sibling declarations.
    // Keep the existing recovery boundary and validate each fragment separately.
  }
  const out = [];
  let start = 0;
  while (start < code.length) {
    const i = topLevelIndex(code, ';', start);
    const raw = code.slice(start, i < 0 ? code.length : i);
    const fragment = raw.trim();
    if (fragment) out.push({ code: fragment, start: start + raw.indexOf(fragment) });
    if (i < 0) break;
    start = i + 1;
  }
  return out;
}

function splitStatements(code) {
  return statementParts(code).map(part => part.code);
}

function collectBindings(pattern, names) {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier': names.push(pattern.name); break;
    case 'RestElement': collectBindings(pattern.argument, names); break;
    case 'AssignmentPattern': collectBindings(pattern.left, names); break;
    case 'ArrayPattern': pattern.elements.forEach(item => collectBindings(item, names)); break;
    case 'ObjectPattern': pattern.properties.forEach(item => collectBindings(item.value || item.argument, names)); break;
  }
}

function declarationNames(code) {
  const names = [];
  try {
    for (const node of parse(code, { ecmaVersion: 2022 }).body) {
      if (node.type === 'VariableDeclaration') node.declarations.forEach(d => collectBindings(d.id, names));
      if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') collectBindings(node.id, names);
    }
  } catch { /* The validator reports malformed statements separately. */ }
  return names;
}

function initializer(rhs, site) {
  // Guard argument evaluation, not just the hook factory. Reserve exactly
  // one positional slot even when an argument fails before the hook starts.
  const hook = /^DIL\s*\.\s*use(State|Ref|Memo|Callback|Effect)\s*\(/.exec(rhs);
  if (hook) return `__dil.compute(()=>(${rhs}),${site},${JSON.stringify(hook[1])})`;
  return `__dilSafe(()=>(${rhs}),undefined,${site})`;
}

function rewriteStatement(code, site = 'undefined') {
  const src = code.trim().replace(/;\s*$/, '');

  const us = USE_STATE_DECL.exec(src);
  if (us) {
    const open = us[0].length - 1;
    const args = readBalanced(src, open, '(', ')');
    if (!args.ok) return src;
    const init = args.inner.trim() || 'undefined';
    const start = us[0].indexOf('DIL.useState');
    const call = topLevelIndex(args.inner, ',') >= 0 ? src.slice(start)
      : `DIL.useState(${init},{key:${JSON.stringify(us[2])}})${src.slice(args.end)}`;
    return src.slice(0, start) + initializer(call, site);
  }

  if (/^(const|let|var)\s*[\[{]/.test(src)) {
    let declaration;
    try { declaration = parse(src, {ecmaVersion: 2022}).body[0]; } catch { return src; }
    if (declaration?.declarations?.length !== 1) return src;
    const { id, init } = declaration.declarations[0];
    if (!init) return src;
    const names = [];
    collectBindings(id, names);
    const tuple = '[' + names.join(',') + ']';
    const pattern = src.slice(id.start, id.end);
    const value = initializer(src.slice(init.start, init.end), site);
    // An initializer may succeed but still not match a nested pattern. Keep
    // defaults and rest bindings inside the guard and expose only the locals.
    return `${declaration.kind} ${tuple}=__dilSafe(()=>{const ${pattern}=${value};return ${tuple}},[],${site})`;
  }

  const pd = PLAIN_DECL.exec(src);
  if (pd) {
    const rhs = src.slice(pd[0].length).trim();
    if (!rhs) return src;
    if (topLevelIndex(rhs, ',') >= 0 || topLevelIndex(rhs, ';') >= 0) return src; // multi-declarator
    return `${pd[1]} ${pd[2]} = ${initializer(rhs, site)}`;
  }
  if (/^DIL\s*\.\s*useEffect\s*\(/.test(src)) return initializer(src, site);
  // Declarations must stay at function scope; a bare expression statement
  // (`items.sort(...)`, a stray identifier) can throw, so it gets its own guard.
  if (/^(const|let|var|function|async\s+function|class|if|for|while|switch|try|return)\b/.test(src)) return src;
  return `try{${src}}catch{try{if(typeof __dilReport==="function")__dilReport(${site})}catch{}}`;
}

/** The `useState` keys a list of statements declares, in order. */
function stateKeysOf(statements) {
  return statements.map((s) => USE_STATE_DECL.exec(s)).filter(Boolean).map((m) => m[2]);
}

module.exports = { splitStatements, statementParts, rewriteStatement, stateKeysOf, declarationIssue, declarationNames };
