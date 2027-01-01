'use strict';
/**
 * The compiler's view of the component vocabulary.
 *
 *   intrinsic  built-in tags rendered by the host renderer (`box`, `chart`, …)
 *   shim       chart content props lowered by the compiler
 *   host       registered host tags or unsupported tags, resolved through
 *              `appData.opGenui.componentResults[__resolutionId]`
 */

// Shared by the parser, declaration pass and DOM registry. Only the names in
// this vocabulary may create a native HTML element; attributes stay opt-in.
const HTML_TEXT = Object.freeze([
  'div', 'span', 'p', 'b', 'strong', 'i', 'em', 'small', 'sub', 'sup',
  'abbr', 'bdi', 'bdo', 'cite', 'data', 'del', 'dfn', 'ins', 'kbd', 'mark',
  'q', 'ruby', 'rt', 'rp', 's', 'samp', 'time', 'u', 'var', 'address',
  'blockquote', 'figure', 'figcaption', 'dl', 'dt', 'dd',
]);
const HTML_LAYOUT = Object.freeze(['section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'hgroup']);
const LAYOUT_TAGS = new Set(['column', 'card', 'box', 'row', 'grid', 'grid-item',
  ...HTML_LAYOUT, 'div', 'details', 'figure', 'blockquote', 'dl', 'dd']);
const HTML_HEADINGS = Object.freeze({ h1: '2xl', h2: 'xl', h3: 'lg', h4: 'md', h5: 'sm', h6: 'xs' });
const HTML_NAMES = Object.freeze([
  ...HTML_TEXT, ...HTML_LAYOUT, ...Object.keys(HTML_HEADINGS),
  'br', 'hr', 'img', 'a', 'ul', 'ol', 'li', 'wbr', 'details', 'summary',
  'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'option', 'optgroup',
]);
const INTRINSIC = new Set([
  'box', 'row', 'column', 'grid', 'grid-item', 'card', 'divider', 'spacer',
  'text', 'title', 'caption', 'bold', 'label', 'code', 'icon', 'badge',
  'button', 'input', 'textarea', 'checkbox', 'radio', 'radio-group', 'select',
  'slider', 'timeline', 'segmented-control', 'table', 'table-row', 'table-cell',
  'list', 'list-item', 'progress', 'chart', 'pie-chart', 'image', 'link',
  'pre', 'spinner', 'switch', 'form', 'math', 'audio', 'video', 'app',
  'svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'path', 'polyline', 'polygon', 'svg-text', 'tspan',
  ...HTML_NAMES,
  'code-block', 'markdown-break', 'markdown-em', 'markdown-del', 'markdown-fragment',
]);

const BUILTIN_NAMES = new Map([...INTRINSIC, 'AppBlock'].map(name => [name.toLowerCase(), name]));
const HOST_NAMES = new Map([['memorycite', 'MemoryCite']]);

/** Registries cannot contain two implementations/policies for the same tag. */
function assertUniqueNames(names) {
  const seen = new Map();
  for (const name of names) {
    const folded = name.toLowerCase();
    if (seen.has(folded)) throw new TypeError(`Duplicate component names: ${seen.get(folded)}, ${name}`);
    seen.set(folded, name);
  }
}

function createNameResolver(names = []) {
  assertUniqueNames(names);
  const registered = new Map(names.map(name => [name.toLowerCase(), name]));
  return name => BUILTIN_NAMES.get(name.toLowerCase()) || HOST_NAMES.get(name.toLowerCase())
    || registered.get(name.toLowerCase()) || name;
}

const canonicalName = createNameResolver();

function registerHostName(name) {
  const folded = name.toLowerCase(), previous = HOST_NAMES.get(folded) || BUILTIN_NAMES.get(folded);
  if (BUILTIN_NAMES.has(folded) || (previous && previous !== name)) {
    throw new TypeError(`Duplicate component names: ${previous}, ${name}`);
  }
  HOST_NAMES.set(folded, name);
}

function lookupComponent(registry, name) {
  const folded = name.toLowerCase();
  const key = Object.keys(registry || {}).find(key => key.toLowerCase() === folded);
  return key === undefined ? undefined : registry[key];
}

function isIntrinsic(name) {
  // Lowercase alone does not make an unknown tag native: host resolution must
  // remain available for lowercase custom registrations as well.
  return INTRINSIC.has(name);
}

/**
 * `<Chart content={…}/>` is not a host widget: the compiler swaps it for a shim that
 * validates the model's chart spec and lowers it to intrinsic `chart` / `pie-chart`
 * (the artifact calls it `DilChartContentPropShim`; the stream labels it
 * `charts_widget_v2`). Written fresh for the replica — same contract, smaller body.
 */
const CHART_SHIM = `function DilChartContentPropShim({content=undefined,fallback=null}){
const c = __dilSafe(()=>(content ?? {}),{});
const data = __dilSafe(()=>(Array.isArray(c.data) ? c.data.filter(r=>r && typeof r==="object" && !Array.isArray(r)) : []),[]);
const valid = __dilSafe(()=>(["bar","line","pie","scatter"].includes(c.chartType) && (data.length>0 || fallback==null)),false);
const raw = __dilSafe(()=>(Array.isArray(c.series) ? c.series.filter(s=>s && typeof s.dataKey==="string") : []),[]);
const series = __dilSafe(()=>((raw.length ? raw : [{dataKey:"value"}]).map(s=>({type:c.chartType,dataKey:s.dataKey,label:s.label ?? s.dataKey,stack:s.stack,valuePrefix:s.valuePrefix,valueSuffix:s.valueSuffix}))),[]);
const xKey = __dilSafe(()=>(typeof c.xKey==="string" ? c.xKey : "name"),"name");
const vertical = __dilSafe(()=>(c.chartType==="bar" && c.layout==="vertical"),false);
if (!valid) return fallback;
const meta = c.meta || {};
return __dil.jsx("card",{"gap":3},
typeof meta.title==="string" ? __dil.jsx("title",{"size":"sm"},meta.title) : null,
typeof meta.description==="string" ? __dil.jsx("text",{"size":"sm","color":"secondary"},meta.description) : null,
c.chartType==="pie"
  ? __dil.jsx("pie-chart",{"data":data,"series":[{dataKey:typeof c.valueKey==="string"?c.valueKey:"value",label:(raw[0]||{}).label,valuePrefix:(raw[0]||{}).valuePrefix}],"xAxis":typeof c.nameKey==="string"?c.nameKey:xKey,"height":240})
  : __dil.jsx("chart",{"data":data,"series":series,"xAxis":{dataKey:xKey,type:c.xType},"layout":vertical?"vertical":"horizontal","height":vertical&&data.length>9?64+data.length*24:240,"showDots":c.chartType==="line"&&data.length<=40}),
typeof meta.footer==="string" ? __dil.jsx("text",{"size":"sm","color":"tertiary"},meta.footer) : null);
}`;

/** Tags the compiler rewrites itself → the function the generated code calls. */
const SHIMS = { Chart: { fn: 'DilChartContentPropShim', source: CHART_SHIM } };

function kindOf(name) {
  if (SHIMS[name]) return 'shim';
  return isIntrinsic(name) ? 'intrinsic' : 'host';
}

/** `genui_components[].type` as labelled in the captured stream. */
const WIDGET_TYPES = { Chart: 'charts_widget_v2', MemoryCite: 'memory_cite' };

function widgetType(name) {
  return WIDGET_TYPES[name] || name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

/**
 * A deterministic, UUID-shaped resolution id for the n-th host component. The real
 * server mints one when it resolves the component (`component_resolution_id`).
 */
function resolutionId(name, index) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const s = `${name}#${index}`;
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0;
    h2 = Math.imul(h2 ^ s.charCodeAt(i), 2246822519) >>> 0;
  }
  const hex = (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).repeat(2);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

module.exports = { INTRINSIC, SHIMS, isIntrinsic, kindOf, widgetType, resolutionId,
  HTML_NAMES, HTML_TEXT, HTML_LAYOUT, HTML_HEADINGS, LAYOUT_TAGS,
  canonicalName, createNameResolver, assertUniqueNames, registerHostName, lookupComponent };
