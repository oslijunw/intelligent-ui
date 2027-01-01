'use strict';
/**
 * AST → JavaScript, in the shape of the captured artifact:
 *
 *   - every text run goes to a constant pool, referenced as `__dilConstants["n"]`
 *   - every expression is wrapped in `__dilSafe(() => expr, fallback)`, so one bad
 *     expression degrades locally instead of blanking the whole interface
 *   - elements become `__dil.jsx(tag, props, ...children)`
 *
 * Host components are emitted as a *string* tag plus a `__resolutionId` prop. The real
 * compiler emits a bare identifier and injects the resolved function into the sandbox;
 * the replica lets the host renderer resolve the name instead. Same fallback
 * behaviour, far less machinery.
 */
const { SHIMS, kindOf, resolutionId } = require('./components');
const { isExpression, isStatement } = require('./validate');
const { rewriteStatement } = require('./statements');
const { parseExpressionAt } = require('acorn');
const { dependenciesOf } = require('./dependencies');

// Presentation can fall back to component defaults. A broken data binding
// must not substitute a made-up measurement or enable a disabled action.
const OPTIONAL_PROPS = new Set(['label', 'title', 'color', 'background', 'opacity', 'fill', 'stroke', 'className']);
const LAYOUT_TAGS = new Set(['box', 'row', 'column', 'grid', 'grid-item', 'card']);
const LAYOUT_PROPS = new Set(['gap', 'padding', 'align', 'justify', 'wrap', 'stack', 'columns',
  'height', 'width', 'minWidth', 'maxWidth', 'aspectRatio', 'shrink', 'flex', 'radius']);

function validEachBinding(binding) {
  const source = `(${binding}) => null`;
  try {
    const node = parseExpressionAt(source, 0, { ecmaVersion: 2022 });
    return node.type === 'ArrowFunctionExpression' && node.end === source.length
      && node.params.length >= 1 && node.params.length <= 2
      && ['Identifier', 'ObjectPattern', 'ArrayPattern'].includes(node.params[0].type)
      && (node.params.length === 1 || node.params[1].type === 'Identifier');
  } catch { return false; }
}

/** A JSON-parseable object/array literal can go to the constant pool (no eval). */
function hoistable(expr) {
  const t = expr.trim();
  if (t.length < 24 || !(t.startsWith('[') || t.startsWith('{'))) return false;
  try {
    const v = JSON.parse(t);
    return v != null && typeof v === 'object';
  } catch {
    return false;
  }
}

function createGenerator(site = () => 'undefined', options = {}) {
  const invalid = []; // { code, pos } — fragments replaced because they do not parse
  /** The expression itself, or `fallback` if it is not valid JavaScript. */
  const expr = (code, pos, fallback = 'undefined', stage = 'expression') => {
    if (isExpression(code)) return code;
    invalid.push({ code: 'invalid_expression', action: 'replaced', stage, pos });
    return fallback;
  };
  const constants = {};
  let constSeq = 0;
  const components = new Set();
  const shims = new Set();
  const resolutions = {};
  let hostSeq = 0;
  let memoDepth = 0;
  const cache = options.compilationCache;

  const constant = (value) => {
    const key = String(constSeq++);
    constants[key] = value;
    return `__dilConstants[${JSON.stringify(key)}]`;
  };

  const gen = (node) => {
    const key = cache && node.type === 'element' && node.closed
      ? JSON.stringify([!!options.streaming, !!options.memoize, memoDepth, constSeq, hostSeq, node]) : null;
    const cached = key && cache.generated.get(key);
    if (cached && cached.bindings.every(([name, immutable]) => options.memoBindings.has(name) === immutable)) {
      cache.generated.delete(key); cache.generated.set(key, cached);
      Object.assign(constants, structuredClone(cached.constants)); Object.assign(resolutions, structuredClone(cached.resolutions));
      constSeq = cached.constEnd; hostSeq = cached.hostEnd;
      for (const value of Object.values(cached.resolutions)) components.add(value.componentName);
      for (const name of cached.shims) shims.add(name);
      invalid.push(...cached.invalid); cache.stats.reusedNodes++;
      return cached.code;
    }
    const start = constSeq, hostKeys = new Set(Object.keys(resolutions)), invalidStart = invalid.length;
    const code = genNode(node);
    if (key) {
      const usedShims = new Set();
      const visit = n => {
        if (n.type === 'element') { if (kindOf(n.name) === 'shim') usedShims.add(n.name); n.children.forEach(visit); }
        else if (n.type === 'if') n.branches.forEach(b => b.body.forEach(visit));
        else if (n.type === 'each') n.body.forEach(visit);
      };
      visit(node);
      const references = new Set();
      const bindings = n => {
        const names = dependenciesOf(n);
        if (names) { names.forEach(name => references.add(name)); return; }
        if (n.type === 'element') n.children.forEach(bindings);
        else if (n.type === 'if') n.branches.forEach(b => b.body.forEach(bindings));
        else if (n.type === 'each') n.body.forEach(bindings);
      };
      if (options.memoize) bindings(node);
      cache.remember(key, { code, constEnd: constSeq, hostEnd: hostSeq,
        constants: structuredClone(Object.fromEntries(Object.entries(constants).filter(([id]) => Number(id) >= start))),
        resolutions: structuredClone(Object.fromEntries(Object.entries(resolutions).filter(([id]) => !hostKeys.has(id)))),
        invalid: invalid.slice(invalidStart), shims: [...usedShims],
        bindings: [...references].map(name => [name, options.memoBindings.has(name)]) });
      cache.stats.generatedNodes++;
    }
    return code;
  };

  const genNode = (node) => {
    switch (node.type) {
      case 'text':
        return constant(node.value);
      case 'expr': {
        // Preserve the exact body fragment only on failure; a successful null or
        // undefined remains empty. Wait until streaming finishes before recovery.
        const fallback = options.streaming ? 'null' : constant(node.source ?? `{${node.code}}`);
        if (node.recoveryText !== undefined) return fallback;
        return `__dil.text(()=>(${expr(node.code, node.pos, 'null')}),${fallback},${site(node.pos, 'expression')})`;
      }
      case 'if':
        return genIf(node);
      case 'each': {
        // the list is guarded too: a missing array must not take the tree down
        const body = genBranch(node);
        const list = expr(node.list, node.pos, '[]', 'iteration');
        if (!validEachBinding(node.item.trim())) {
          invalid.push({ code: 'invalid_each_binding', action: 'dropped', pos: node.pos });
          return 'null';
        }
        const item = node.item;
        return `__dilSafe(()=>(__dil.rows((${list})).map((${item})=>__dilSafe(()=>(${body}),null,${site(node.pos, 'iteration')}))),null,${site(node.pos, 'iteration')})`;
      }
      case 'element':
        if (!node.closed && !node.children.length) return '';
        return genElement(node);
      default:
        return ''; // `stmt` is hoisted, not part of the tree
    }
  };

  const genIf = (node) => {
    let out = 'null';
    for (let i = node.branches.length - 1; i >= 0; i--) {
      const b = node.branches[i];
      const body = genBranch(b);
      out = b.cond == null ? body : `(__dilSafe(()=>(${expr(b.cond, node.pos, 'false', 'condition')}),false,${site(node.pos, 'condition')}))?${body}:${out}`;
    }
    return out;
  };

  const genBranch = ({ body, statements }) => {
    // A local can shadow a memoized document binding. Generate the subtree
    // in its own scope and evaluate it only for the selected branch/row.
    if (statements) memoDepth++;
    const kids = body.map(gen).filter(Boolean);
    if (statements) memoDepth--;
    if (!kids.length) return 'null';
    const tree = kids.length === 1 ? kids[0] : `__dil.jsx(__dil.Fragment,null,${kids.join(',')})`;
    if (!statements) return tree;
    const locals = statements.map(({ code, pos }) => rewriteStatement(code, site(pos, 'statement')) + ';').join('\n');
    const pos = statements[0].pos;
    if (!isStatement(locals)) {
      invalid.push({ code: 'invalid_statement', action: 'dropped', stage: 'statement', pos });
      return tree;
    }
    return `__dilSafe(()=>{\n${locals}\nreturn ${tree};\n},null,${site(pos, 'statement')})`;
  };

  /** Can evaluating this attribute throw? JSON literals (`{3}`, `{true}`, `{[…]}`) cannot. */
  const isDynamic = (attr) => {
    if (attr.kind !== 'expr' && attr.kind !== 'raw') return false;
    try {
      JSON.parse(attr.value.trim());
      return false;
    } catch {
      return true;
    }
  };

  const genProp = (attr, kind, tag) => {
    const key = JSON.stringify(attr.name);
    switch (attr.kind) {
      case 'boolean':
        return `${key}:true`;
      case 'string':
        return `${key}:${JSON.stringify(attr.value)}`;
      case 'raw':
        return `${key}:${expr(attr.value, attr.pos)}`;
      default: {
        const fallback = attr.name === 'disabled' || attr.name === 'hidden' ? 'true'
          : /^on[A-Z]/.test(attr.name) ? '__dil.invalidEvent' : 'undefined';
        const value = expr(attr.value.trim() || 'undefined', attr.pos, fallback, 'attribute');
        // shim props are evaluated eagerly inside the shim, so guard them like the artifact
        if (kind === 'shim') return `${key}:__dilSafe(()=>(${value}),void 0,${site(attr.pos, 'expression')})`;
        if (isDynamic(attr) && (OPTIONAL_PROPS.has(attr.name) || (LAYOUT_TAGS.has(tag) && LAYOUT_PROPS.has(attr.name))
            || (attr.name === 'data' && (tag === 'chart' || tag === 'pie-chart')) || fallback !== 'undefined')) {
          return `${key}:__dilSafe(()=>(${value}),${fallback},${site(attr.pos, 'attribute')})`;
        }
        return `${key}:${hoistable(value) ? constant(JSON.parse(value)) : value}`;
      }
    }
  };

  const genElement = (node) => {
    const constantStart = constSeq;
    const candidates = options.memoize && !memoDepth && node.closed ? dependenciesOf(node) : null;
    const dependencies = candidates && candidates.every(name => options.memoBindings.has(name)) ? candidates : null;
    const kind = kindOf(node.name);
    const props = [];
    if (kind === 'shim') shims.add(node.name);
    if (kind === 'host') {
      components.add(node.name);
      const id = resolutionId(node.name, hostSeq++);
      resolutions[id] = { status: 'resolved', state: {}, componentName: node.name };
      props.push(`"__resolutionId":${constant(id)}`);
    }
    for (const a of node.attrs) {
      // Prose revisions change data, not the executable program. Keeping their
      // source in the constant pool also lets the Worker reuse its JS factory.
      if (options.memoize && node.name === 'markdown-fragment' && a.name === 'source' && a.kind === 'string') props.push(`"source":${constant(a.value)}`);
      else props.push(genProp(a, kind, node.name));
    }

    const tag = kind === 'shim' ? SHIMS[node.name].fn : JSON.stringify(node.name);
    // Attributes and component failures retain their existing element boundary.
    // Body expressions have their own guard so one failure cannot hide siblings.
    const guarded = kind !== 'intrinsic' || node.attrs.some(isDynamic);
    if (dependencies) memoDepth++;
    const kids = node.children.map(gen).filter(Boolean);
    if (dependencies) memoDepth--;
    const call = `__dil.jsx(${[tag, props.length ? `{${props.join(',')}}` : 'null', ...kids].join(',')})`;
    const code = guarded ? `__dilSafe(()=>(${call}),null,${site(node.pos, 'element')})` : call;
    if (!dependencies || kind === 'shim') return code;
    const values = Array.from({ length: constSeq - constantStart }, (_, index) => `__dilConstants[${JSON.stringify(String(constantStart + index))}]`);
    const identity = node.pos + ':' + code;
    const setters = dependencies.map((name, index) => dependencies.setters.includes(name) ? index : -1).filter(index => index >= 0);
    return `__dil.memo(${JSON.stringify(cache ? cache.memoKey(identity) : identity)},()=>[${dependencies.concat(values).join(',')}],()=>(${code}),${JSON.stringify(setters)})`;
  };

  return {
    generate(nodes) {
      return {
        tree: genBranch({ body: nodes }),
        constants,
        components: [...components],
        shimSources: [...shims].map((name) => SHIMS[name].source),
        resolutions,
        invalid,
      };
    },
  };
}

module.exports = { createGenerator };
