'use strict';
/**
 * DIL compiler — turns model-authored "Intelligent UI" source into a program.
 *
 *   source ─ parser ──► AST + recovery diagnostics          (never throws)
 *            ├ repair      undeclared state, code fences (reported as diagnostics)
 *            ├ markdown    prose → title / text / list elements
 *            ├ statements  {@body} → keyed / guarded statements
 *            ├ codegen     tree → __dil.jsx(...) + constant pool
 *            ├ fallback    static markdown projection
 *            └ genui-components   widget source spans for the stream
 *
 * Output shape mirrors the captured artifact:
 *
 *   function __dilSafe(evaluate,failureValue){try{return evaluate()}catch{return failureValue}}
 *   DIL.render(__dil.jsx(()=>{
 *     const __dilConstants=DIL.useConstants();
 *     const [tab,setTab] = DIL.useState("overview",{key:"tab"});
 *     return __dil.jsx("box",{gap:2},__dilConstants["0"], …);
 *   },{"key":"body:0"}));
 */
const { parse } = require('./parser');
const { createGenerator } = require('./codegen');
const { splitStatements, rewriteStatement, stateKeysOf, declarationNames } = require('./statements');
const { toFallback, tidyFallback } = require('./fallback');
const { genuiComponents, genuiComponentPatches } = require('./genui-components');
const { readBalanced, splitEachClause } = require('./scanner');
const { lowerMarkdown, preserveMarkdown } = require('./markdown');
const { prepareDocument, repairUndeclaredState, findFences } = require('./repair');
const { lineCol } = require('./scanner');
const { isExpression, isProgram } = require('./validate');
const { INTRINSIC, resolutionId, createNameResolver } = require('./components');
const { createCompilationCache } = require('./incremental');
const { immutableBindings } = require('./dependencies');

const PROTOCOL_VERSION = 1;
const SAFE_PRELUDE = 'function __dilSafe(evaluate,failureValue,site){try{return evaluate()}catch{try{if(typeof __dilReport==="function")__dilReport(site)}catch{}return failureValue}}';

/** `clean`, or `code×n` pairs — the one-line form the UI shows. */
function summarize(diagnostics) {
  if (!diagnostics.length) return 'clean';
  const counts = new Map();
  for (const d of diagnostics) counts.set(d.code, (counts.get(d.code) || 0) + 1);
  return [...counts].map(([k, v]) => `${k}×${v}`).join(' ');
}

// A closed vocabulary of data-only layout nodes. Reject the whole fast path
// on code, untrusted attribute names, shims, or unsupported node shapes.
const staticTags = new Set(['box', 'column', 'row', 'grid', 'grid-item', 'card', 'divider', 'spacer',
  'text', 'title', 'caption', 'bold', 'label', 'badge', 'table', 'table-row', 'table-cell',
  'list', 'list-item', 'markdown-fragment', 'markdown-break', 'markdown-em', 'markdown-del']);

function staticLayout(nodes) {
  let remaining = 6000;
  function convert(node, depth) {
    if (depth > 60 || --remaining < 0) return null;
    if (node.type === 'text' && node.value) return { t: '#text', v: node.value };
    if (node.type !== 'element' || !staticTags.has(node.name) || (!node.closed && !node.children.length)) return null;
    const p = {};
    for (const a of node.attrs) {
      if (a.kind !== 'string' || !/^(key|gap|align|justify|size|tone|variant|source|weight|color)$/.test(a.name)) return null;
      p[a.name] = a.value;
    }
    const c = [];
    for (const child of node.children) {
      if (child.type === 'element' && !child.closed && !child.children.length) continue;
      const next = convert(child, depth + 1);
      if (!next) return null;
      c.push(next);
    }
    return { t: node.name, p, c };
  }
  const children = [];
  for (const node of nodes) {
    if (node.type === 'element' && !node.closed && !node.children.length) continue;
    const child = convert(node, 0);
    if (!child) return null;
    children.push(child);
  }
  if (!children.length) return undefined;
  return children.length === 1 ? children[0] : { t: '#frag', c: children };
}

function compile(source, options = {}) {
  const t0 = Date.now();
  const { nodes, diagnostics: parseDiagnostics } = options.compilationCache ? options.compilationCache.parse(source, options) : parse(source, options);
  const diagnostics = [...parseDiagnostics];
  const issues = [];
  const declarations = prepareDocument(nodes, source, options, issues);
  for (const { pos, ...issue } of issues) diagnostics.push({ ...issue, ...lineCol(source, pos) });
  // Invalid body expressions stay opaque through Markdown lowering. They are
  // literal source, never another opportunity to parse markup or execute code.
  const recoverExpressions = list => {
    for (const node of list) {
      if (node.type === 'expr' && (node.complete === false || !isExpression(node.code))) {
        node.recoveryText = node.source;
        node.deferred = Boolean(options.streaming);
        if (node.complete !== false) diagnostics.push({ code: 'invalid_expression', action: 'replaced', stage: 'expression', ...lineCol(source, node.pos) });
      } else if (node.type === 'if') node.branches.forEach(branch => recoverExpressions(branch.body));
      else if (node.type === 'each') recoverExpressions(node.body);
      else if (node.type === 'element') recoverExpressions(node.children);
    }
  };
  recoverExpressions(nodes);
  const declared = declarations.map(item => item.code);
  const implicit = repairUndeclaredState(nodes, declared, options.streaming);
  // Prose is lowered to title/text/list elements for the program; the fallback keeps
  // the original markdown, which is what a non-sandbox client should show anyway.
  const lowered = options.preserveMarkdown ? preserveMarkdown(nodes, source) : lowerMarkdown(nodes);
  const resolveName = createNameResolver(options.componentNames);
  const normalize = (list, inHead = false) => {
    for (const node of list) {
      if (node.type === 'if') { node.branches.forEach(branch => normalize(branch.body, inHead)); continue; }
      if (node.type === 'each') { normalize(node.body, inHead); continue; }
      if (node.type !== 'element') continue;
      node.name = resolveName(node.name);
      if (node.name === 'tr' && !node.attrs.some(a => a.name === 'header')) {
        const cells = node.children.filter(c => c.name === 'td' || c.name === 'th');
        if (inHead || (cells.length && cells.every(cell => cell.name === 'th')))
          node.attrs.push({name:'header', kind:'boolean', value:true, pos:node.pos});
      }
      // Chart's two existing interfaces are selected by props, never tag casing.
      if (node.name === 'chart' && node.attrs.some(attr => attr.name === 'content')) {
        if (node.attrs.some(attr => attr.name === 'data' || attr.name === 'series')) {
          diagnostics.push({ code: 'conflicting_chart_inputs', action: 'fallback', ...lineCol(source, node.pos) });
          node.name = 'text'; node.attrs = [];
          node.children = [{ type: 'text', value: '图表参数冲突：请使用 content 或 data/series。', pos: node.pos, end: node.end }];
        } else node.name = 'Chart';
      }
      normalize(node.children, node.name === 'thead');
    }
  };
  normalize(lowered);
  const partialLayout = options.streaming && diagnostics.length && diagnostics.every(d =>
    ['unclosed_tag', 'unclosed_block', 'unterminated_tag', 'unterminated_string'].includes(d.code));
  if (options.staticLayout && (partialLayout || (!diagnostics.length && nodes.some(n =>
      n.type === 'element' && ['card', 'box', 'grid', 'row', 'column', 'table', 'list'].includes(n.name))))
      && nodes.every(n => n.type === 'element' || n.type === 'text')) {
    const staticTree = staticLayout(lowered);
    if (staticTree || (staticTree === undefined && partialLayout)) return { staticTree, deferred: !staticTree, protocolVersion: PROTOCOL_VERSION, code: '', constants: {}, appData: {},
      stateKeys: [], requiredComponents: [], fallbackMarkdown: tidyFallback(toFallback(nodes)), proseMarkdown: '', diagnostics };
  }
  const site = (pos, boundary) => JSON.stringify({ ...((options.sourceLocation || ((offset) => lineCol(source, offset)))(pos ?? 0)), boundary });
  const statements = [...implicit.statements, ...declared];
  const { tree, constants, components, shimSources, resolutions, invalid } = createGenerator(site,
    { ...options, memoBindings: options.memoize ? immutableBindings(statements) : new Set() }).generate(lowered);
  for (const r of [...implicit.repairs, ...findFences(nodes), ...invalid]) {
    const { pos, ...rest } = r;
    diagnostics.push({ ...rest, ...lineCol(source, pos) });
  }

  const body = [
    'const __dilConstants=DIL.useConstants();',
    'const __dilModelDataBindings=DIL.useAppData((appData)=>appData.opGenui?.modelDataBindings??{});',
    ...implicit.statements.map((s, i) => `${rewriteStatement(s, site(implicit.repairs[i].pos, 'statement'))};`),
    ...declarations.map(({ code, pos }) => `${rewriteStatement(code, site(pos, 'statement'))};`),
    `return ${tree};`,
  ].join('\n');

  let code = [SAFE_PRELUDE, ...shimSources, `DIL.render(__dil.jsx(()=>{\n${body}\n},{"key":"body:0"}));`].join('\n\n');
  // Last line of defence: every fragment was checked, but if their composition still
  // does not parse, ship the fallback as plain text rather than a program that throws.
  if (!isProgram(code)) {
    // Keep a static first-render fallback. The runtime can retain an older
    // working program instead, without ever installing this as a new runner.
    const names = new Set();
    const conflict = declarations.find(d => declarationNames(d.code).some(name => {
      if (names.has(name)) return true;
      names.add(name);
      return false;
    }));
    diagnostics.push({ code: 'invalid_program', action: 'fallback', ...lineCol(source, conflict?.pos ?? 0) });
    code = `${SAFE_PRELUDE}\n\nDIL.render(__dil.jsx(()=>__dil.jsx("text",null,${JSON.stringify(tidyFallback(toFallback(nodes)))}),{"key":"body:0"}));`;
  }

  return {
    ok: diagnostics.length === 0,
    protocolVersion: PROTOCOL_VERSION,
    source,
    sourceLength: source.length,
    code,
    codeLength: code.length,
    constants,
    constantCount: Object.keys(constants).length,
    requiredComponents: components,
    // Shipped next to the code: one entry per host component occurrence, keyed by the
    // id the compiled code passes as `__resolutionId`.
    appData: { opGenui: { componentResults: resolutions, modelDataBindings: options.modelDataBindings || {} } },
    genuiComponents: genuiComponents(lowered, source, Object.keys(resolutions)),
    stateKeys: stateKeysOf(statements),
    fallbackMarkdown: tidyFallback(toFallback(nodes)),
    proseMarkdown: tidyFallback(toFallback(nodes.filter((node) => node.type === 'text' || (node.type === 'element' && ['code', 'pre'].includes(node.name))))),
    diagnostics,
    diagnosticSummary: summarize(diagnostics),
    durationMs: Date.now() - t0,
    compiledAt: new Date().toISOString(),
  };
}

module.exports = {
  createCompiler() {
    const compilationCache = createCompilationCache();
    return { compile: (source, options = {}) => compile(source, { ...options, compilationCache }), stats: compilationCache.stats };
  },
  compile,
  parse,
  genuiComponentPatches,
  // exposed for tests and tooling
  readBalanced,
  splitEachClause,
  splitStatements,
  rewriteStatement,
  resolutionId,
  toFallback,
  tidyFallback,
  PROTOCOL_VERSION,
  INTRINSIC,
};
