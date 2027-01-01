import type { ComponentHandle, Tree } from './policy';
import { applyCommon, space } from '../vendor/dil/renderer/dom.js';
import vocabulary from '../vendor/dil/compiler/components.js';

type Factory = (props: Record<string, any>, context: any) => ComponentHandle;

export const htmlComponentNames = vocabulary.HTML_NAMES;

type Choice = { label: string; value: string | number | boolean; disabled: boolean; selected: boolean };
const fromChildren = Symbol('option children');
const textOf = (node: Tree): string => node.t === '#text' ? node.v ?? '' : (node.c ?? []).map(textOf).join('');
const primitive = (value: unknown): value is Choice['value'] => typeof value === 'string' || typeof value === 'boolean'
  || (typeof value === 'number' && Number.isFinite(value));

// Read only evaluated, policy-filtered data. This handles DIL branches and
// loops without turning option text into code, HTML, or a second expression.
export function prepareSelects(node: Tree | null) {
  if (!node?.c?.length) return;
  if (node.t !== 'select') {
    for (const child of node.c) prepareSelects(child);
    return;
  }
  if (node.p && Object.hasOwn(node.p, 'options')) return;
  const choices: Choice[] = [];
  function collect(children: Tree[], group = '', disabled = false) {
    for (const child of children) {
      const props = child.p ?? {};
      if (props.hidden) continue;
      if (child.t === '#frag') collect(child.c ?? [], group, disabled);
      if (child.t === 'optgroup') collect(child.c ?? [], primitive(props.label) ? String(props.label) : '', disabled || !!props.disabled);
      if (child.t !== 'option') continue;
      const text = textOf(child).trim();
      const label = primitive(props.label) ? String(props.label) : text;
      const value = props.value ?? (text || label);
      if (!primitive(value)) continue;
      choices.push({ label: group ? group + ' · ' + label : label, value, disabled: disabled || !!props.disabled, selected: !!props.selected });
    }
  }
  collect(node.c);
  node.p = { ...node.p, options: choices, [fromChildren]: true };
}

// Delegate the DOM, change event and typed readValue to DIL's select.
function htmlSelect(select: Factory): Factory {
  return (props, context) => {
    const handle = select(props, context);
    const field = handle.node.querySelector('select');
    if (!field) return handle;
    let initialized = false;
    let initial: Choice['value'] | undefined;
    const update = (next: Record<string, any> & { [fromChildren]?: boolean }) => {
      if (!next[fromChildren]) {
        if (initialized) for (const opt of field.options) opt.disabled = false;
        initialized = false;
        handle.update(next);
        return;
      }
      const choices: Choice[] = next.options;
      const selected = choices.filter(o => o.selected).at(-1)?.value;
      const keep = initialized && initial === selected && choices.some(o => String(o.value) === field.value && !o.disabled);
      const value = next.value ?? (keep ? field.value : selected ?? choices.find(o => !o.disabled)?.value);
      handle.update({ ...next, value });
      for (let i = 0; i < choices.length; i++) {
        if (field.options[i].disabled !== choices[i].disabled) field.options[i].disabled = choices[i].disabled;
      }
      initial = selected; initialized = true;
    };
    // The DIL factory owns the option DOM. Patching children again would
    // also print every option (including hidden ones) outside the field.
    return { ...handle, childHost: null, update };
  };
}

export function htmlFactories(doc: Document, factories: Record<string, Factory>): Record<string, Factory> {
  const result: Record<string, Factory> = {};
  for (const tag of vocabulary.HTML_TEXT) {
    result[tag] = props => {
      const node = doc.createElement(tag);
      if (tag === 'p') node.className = 'dil-text';
      if (tag === 'figcaption') node.className = 'dil-text dil-caption';
      if (tag === 'dt') node.className = 'dil-label';
      if (tag === 'kbd' || tag === 'samp') node.className = 'dil-code';
      const update = (next: Record<string, any>) => {
        applyCommon(node, next);
        if (tag === 'abbr') node.title = typeof next.title === 'string' ? next.title : '';
        if (tag === 'bdi' || tag === 'bdo') node.dir = ['ltr','rtl','auto'].includes(next.dir) ? next.dir : 'auto';
      };
      update(props);
      return { node, update };
    };
  }
  for (const tag of ['br','wbr']) result[tag] = () => ({ node: doc.createElement(tag), childHost: null, update() {} });
  result.details = () => {
    const node = doc.createElement('details');
    node.className = 'dil-card';
    let lastOpen: boolean | undefined;
    return {node, update(next) {
      applyCommon(node, next);
      node.style.padding = space(next.padding);
      // A stream repaint must not undo a manual toggle. Only an actual
      // change of the declared open value takes over from the browser.
      const open = next.open == null ? undefined : next.open !== false && next.open !== 'false';
      if (open !== undefined && open !== lastOpen) node.open = open;
      lastOpen = open;
    }};
  };
  result.summary = () => {
    const node = doc.createElement('summary');
    node.className = 'dil-title dil-title-sm';
    return {node, update: next => applyCommon(node, next)};
  };
  for (const tag of ['thead', 'tbody', 'tfoot']) result[tag] = () => {
    const node = doc.createElement('div');
    node.setAttribute('role', 'rowgroup');
    return {node, update: next => applyCommon(node, next)};
  };
  // Resolve targets at invocation time so explicit host overrides stay effective.
  const alias = (target: string, extra: Record<string, any> = {}, role?: string): Factory => (props, context) => {
    const handle = factories[target]({ ...props, ...extra }, context);
    if (role) handle.node.setAttribute('role', role);
    return { ...handle, update: next => handle.update({ ...next, ...extra }) };
  };
  const roles: Record<string, string> = {article:'article', main:'main', aside:'complementary', nav:'navigation'};
  for (const name of vocabulary.HTML_LAYOUT) result[name] = alias('column', {}, roles[name]);
  for (const [name, size] of Object.entries(vocabulary.HTML_HEADINGS)) {
    const title = alias('title', {size}, 'heading');
    result[name] = (props, context) => {
      const handle = title(props, context);
      handle.node.setAttribute('aria-level', name.slice(1));
      return handle;
    };
  }
  result.tr = alias('table-row');
  result.td = alias('table-cell');
  result.th = (props, context) => alias('table-cell', {}, props.scope === 'row' ? 'rowheader' : 'columnheader')(props, context);
  result.select = htmlSelect(factories.select);
  result.option = result.optgroup = alias('text');
  result.hr = alias('divider');
  result.img = alias('image');
  result.a = alias('link');
  result.ul = alias('list', { marker: 'bullet' });
  result.ol = alias('list', { marker: 'number' });
  result.li = alias('list-item');
  return result;
}
