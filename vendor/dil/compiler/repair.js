'use strict';
/**
 * Normalize layout declarations and text shorthand, then diagnose common
 * mistakes in model output before code generation.
 *
 * 1. Undeclared controlled state.
 *      <segmented-control value={usage} onChange={setUsage} options={…}/>
 *    with no `{@body const [usage,setUsage] = DIL.useState(…)}` anywhere. Without a
 *    repair the control is dropped (its props throw). The pair `x` / `setX` is
 *    unambiguous, so declare it, seeding the initial value from the control itself:
 *    the first option, a slider's `min`, an unchecked checkbox, an empty input.
 *
 * 2. Markdown code fences around the whole document (```html … ```). The markup
 *    inside parses fine; the fence lines would render as literal backticks. They are
 *    dropped during markdown lowering (see markdown.js); here we only report them.
 */
const { splitStatements, statementParts, rewriteStatement, declarationIssue } = require('./statements');
const { isExpression, isStatement } = require('./validate');
const { readBalanced } = require('./scanner');

const IDENT = /^[A-Za-z_$][\w$]*$/;
const LAYOUT = new Set(['column', 'card', 'box', 'row', 'grid', 'grid-item']);
const TEXT = new Set(['title', 'caption', 'label', 'text', 'badge', 'bold']);
const OPAQUE = new Set(['code', 'pre', 'code-block', 'AppBlock']);

// Source positions always refer to the original input. Never reparse a string
// attribute as Markdown, an element or an executable expression.
function textContent(node, source, issues) {
  const values = node.attrs.filter(attr => attr.name === 'text');
  if (!values.length || !node.closed) return;
  node.attrs = node.attrs.filter(attr => attr.name !== 'text');
  if (node.children.length) return;
  const attr = values[0];
  node.synthetic = true;
  if (values.length !== 1 || attr.kind === 'boolean') {
    issues.push({ code: 'invalid_text_attribute', action: 'dropped', stage: 'expression', pos: attr.pos });
  } else if (attr.kind === 'string') {
    node.children.push({ type: 'text', value: attr.value, raw: true, pos: attr.pos });
  } else {
    const end = attr.kind === 'expr' ? readBalanced(source, attr.pos).end : attr.pos + attr.value.length;
    node.children.push({ type: 'expr', code: attr.value, pos: attr.pos, end, source: source.slice(attr.pos, end) });
  }
}

// Layout containers are transparent to declarations. Each branch and loop
// body owns a separate declaration list which codegen evaluates in that scope.
function prepareDocument(nodes, source, options, issues) {
  const document = [];
  const custom = new Set((options.componentNames || []).map(name => name.toLowerCase()));
  function visit(list, scope, top = false, svg = false) {
    for (const node of list) {
      if (node.type === 'stmt') {
        if (!top && (node.name !== 'body' || !scope)) {
          issues.push({ code: 'unsupported_statement_scope', action: 'dropped', stage: 'statement', pos: node.pos });
          continue;
        }
        if (!top) {
          const span = readBalanced(source, node.pos);
          if (!span.ok || span.inner.slice('@body'.length).trim() !== node.code) continue;
        }
        const parts = statementParts(node.code);
        for (const { code, start } of parts) {
          // Preserve the directive site for a single declaration. In a script
          // block each guard needs the position of the statement it protects.
          const pos = parts.length > 1 ? node.codePos + start : node.pos;
          const issue = !top && declarationIssue(code, scope !== document);
          if (issue || !isStatement(rewriteStatement(code))) {
            issues.push({ code: issue || 'invalid_statement', action: 'dropped', stage: 'statement', pos });
          } else scope.push({ code, pos });
        }
      } else if (node.type === 'if' || node.type === 'each') {
        for (const branch of node.type === 'if' ? node.branches : [node]) {
          const local = [];
          visit(branch.body, local, false, svg);
          if (local.length) branch.statements = local;
        }
      } else if (node.type === 'element' && !OPAQUE.has(node.name) && node.fencedSvgSource === undefined) {
        const builtin = !custom.has(node.name.toLowerCase());
        // SVG text keeps SVG semantics. Only branch/row-local declarations
        // can cross a group, never turn SVG children into global bindings.
        if (svg || node.name === 'svg') {
          visit(node.children, scope !== document && node.name === 'g' ? scope : null, false, true);
        } else {
          if (builtin && TEXT.has(node.name)) textContent(node, source, issues);
          visit(node.children, builtin && LAYOUT.has(node.name) ? scope : null);
        }
      }
    }
  }
  visit(nodes, document, true);
  return document;
}

/** Every identifier a set of statements declares (`const a`, `[a,setA]`, `function f`). */
function declaredNames(statements) {
  const names = new Set();
  for (const s of statements) {
    let m;
    const destructure = /^(?:const|let|var)\s+\[([^\]]*)\]/.exec(s);
    if (destructure) destructure[1].split(',').map((x) => x.trim()).filter(Boolean).forEach((n) => names.add(n));
    const re = /(?:^|[;\s])(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g;
    while ((m = re.exec(s))) names.add(m[1]);
  }
  return names;
}

/** Initial value for a control whose state was never declared. */
function seedFor(node) {
  const attr = (name) => node.attrs.find((a) => a.name === name);
  const options = attr('options');
  if (options && options.kind === 'expr') {
    try {
      const list = JSON.parse(options.value);
      if (Array.isArray(list) && list.length) {
        const first = list[0];
        return JSON.stringify(first && typeof first === 'object' ? first.value ?? first.label : first);
      }
    } catch {
      // dynamic options: pick the first at runtime — and the list itself may be
      // undeclared too, so the seed must not throw
      const o = `(${options.value})`;
      return `__dilSafe(()=>(${o}[0]?.value ?? ${o}[0]),"")`;
    }
  }
  if (node.name === 'checkbox' || node.name === 'switch') return 'false';
  if (node.name === 'slider') {
    const min = attr('min');
    return min ? (min.kind === 'string' ? JSON.stringify(Number(min.value)) : min.value) : '0';
  }
  if (node.name === 'radio-group') {
    const radio = node.children.find((c) => c.type === 'element' && c.name === 'radio');
    const v = radio && radio.attrs.find((a) => a.name === 'value');
    if (v) return v.kind === 'string' ? JSON.stringify(v.value) : v.value;
  }
  return '""';
}

function controlPairs(nodes, out = []) {
  for (const n of nodes) {
    // Never seed a global hook from a row or a conditional branch. Its value
    // or minimum may depend on bindings unavailable outside that branch.
    if (n.type !== 'element') continue;
    const value = n.attrs.find((a) => (a.name === 'value' || a.name === 'checked') && a.kind === 'expr');
    const change = n.attrs.find((a) => a.name === 'onChange' && a.kind === 'expr');
    if (value && change) {
      const v = value.value.trim();
      const setter = change.value.trim();
      if (IDENT.test(v) && setter === 'set' + v[0].toUpperCase() + v.slice(1)) out.push({ name: v, setter, node: n });
    }
    controlPairs(n.children, out);
  }
  return out;
}

/**
 * @returns {{ statements: string[], repairs: object[] }} statements to prepend, and
 *          diagnostics describing them
 */
function repairUndeclaredState(nodes, statements) {
  const declared = declaredNames(statements);
  const added = [];
  const repairs = [];
  for (const { name, setter, node } of controlPairs(nodes)) {
    if (declared.has(name) || declared.has(setter)) continue;
    declared.add(name);
    declared.add(setter);
    // the control may still be streaming (`options={[{"la`): a seed that does not
    // parse yet starts empty and the next revision keeps the state anyway
    const seed = seedFor(node);
    added.push(`const [${name},${setter}] = DIL.useState(${isExpression(seed) ? seed : '""'})`);
    repairs.push({ code: 'implicit_state', action: 'declared', name, tag: node.name, pos: node.pos });
  }
  return { statements: added, repairs };
}

/** ` ```html ` style fence lines in top-level prose — reported, dropped in lowering. */
function findFences(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type !== 'text') continue;
    const re = /^[ \t]*```[\w-]*[ \t]*$/gm;
    let m;
    while ((m = re.exec(n.value))) out.push({ code: 'stripped_code_fence', action: 'dropped', pos: n.pos + m.index });
  }
  return out;
}

module.exports = { prepareDocument, repairUndeclaredState, findFences, declaredNames, splitStatements };
