/**
 * Patch engine: serialized tree → DOM, updated in place.
 *
 * Tree nodes from the sandbox:
 *   { t:'#text', v }   text
 *   { t:'#frag', c }   fragment (flattened away here)
 *   { t, p, c }        element: tag, props, children
 *
 * Children are matched by index and replaced only when the node kind or tag changes,
 * so element identity survives updates — an <input> keeps focus while the model is
 * still streaming a new revision of its own UI.
 *
 * Handlers never cross the boundary as functions: an `on*` prop is a
 * `{__dilFn:"fnN"}` reference, and firing it sends the id (plus the value read from
 * the DOM) back to the sandbox.
 */
import { createHostComponent } from './components/host.js';

/** prop → default DOM event. `onChange` listens to `input` so typing updates live. */
const EVENTS = {
  onClick: 'click',
  onChange: 'input',
  onInput: 'input',
  onBlur: 'blur',
  onFocus: 'focus',
  onKeyDown: 'keydown',
  onKeyUp: 'keyup',
  onSubmit: 'submit',
};

const isText = (n) => n && n.t === '#text';
const isFrag = (n) => n && n.t === '#frag';

export function flatten(nodes, out = []) {
  for (const n of nodes || []) {
    if (!n) continue;
    if (isFrag(n)) flatten(n.c, out);
    else out.push(n);
  }
  return out;
}

export function createPatcher(factories, ctx) {
  function cleanup(fn) {
    try { fn(); } catch { ctx.onComponentFailure?.('destroy'); }
  }
  function release(record) {
    if (record.failed) return;
    if (!record.text) cleanup(() => ctx.onRemove?.(record.node));
    for (const child of record.children || []) release(child);
    for (const binding of Object.values(record.handle?.bound || {})) record.node.removeEventListener(binding.type, binding.listener);
    if (record.handle?.destroy) cleanup(() => record.handle.destroy());
  }
  function createHandle(tag, props) {
    const withTag = { ...props, __tag: tag };
    const handle = Object.hasOwn(factories, tag) ? factories[tag](withTag, ctx) : createHostComponent(tag, withTag, ctx);
    handle.node.setAttribute('data-d-component', tag);
    handle.tag = tag;
    return handle;
  }

  /** Wire `on*` props to DOM listeners, reusing listeners whose fnId is unchanged. */
  function bindEvents(handle, props) {
    handle.controlledValue = props.value;
    const bound = handle.bound || (handle.bound = {});
    const override = {};
    for (const [domType, prop] of Object.entries(handle.events || {})) override[prop] = domType;

    for (const prop of Object.keys(EVENTS)) {
      const fnId = props[prop] && props[prop].__dilFn;
      const type = override[prop] || EVENTS[prop];
      const prev = bound[prop];
      if (prev && prev.fnId === fnId) continue;
      if (prev) handle.node.removeEventListener(prev.type, prev.listener);
      delete bound[prop];
      if (!fnId) continue;

      const listener = (ev) => {
        if (type === 'submit') ev.preventDefault();
        // the handler lives in the sandbox, so the *value* travels with the event:
        // `setChannel` must be called as `setChannel(newValue)`
        let value;
        try { value = handle.readValue ? handle.readValue(ev) : ev.target && 'value' in ev.target ? ev.target.value : undefined; }
        catch { ctx.onComponentFailure?.('read'); return; }
        if (handle.readValue && value === undefined && type === 'click' && prop === 'onChange') return; // click between segments
        // Normal paints leave focused inputs alone to preserve the caret.
        // On a rejected edit, restore only the field that caused the event
        // and only when the user hasn't already typed a different value.
        const field = ev.target;
        let restore;
        if (type === 'input' && ['input', 'textarea', 'slider'].includes(handle.tag)
            && field?.matches?.('input,textarea') && handle.controlledValue !== undefined) {
          const entered = field.value;
          restore = () => {
            if (field.isConnected && field.value === entered && handle.node.contains(field))
              field.value = String(handle.controlledValue ?? '');
          };
        }
        ctx.onEvent(fnId, [value], { type: ev.type, value, restore });
      };
      handle.node.addEventListener(type, listener);
      bound[prop] = { fnId, type, listener };
    }
  }

  function create(entry) {
    if (isText(entry)) return { text: true, node: document.createTextNode(entry.v), children: [] };
    const handle = createHandle(entry.t, entry.p || {});
    return { text: false, handle, node: handle.node, children: [], key: entry.p?.key };
  }

  function update(rec, entry, identity) {
    if (isText(entry)) {
      if (rec.node.nodeValue !== entry.v) rec.node.nodeValue = entry.v;
      return;
    }
    const props = entry.p || {};
    rec.handle.update({ ...props, __tag: rec.handle.tag });
    bindEvents(rec.handle, props);
    if (rec.handle.childHost !== null) patchChildren(rec.handle.childHost || rec.node, rec.children, flatten(entry.c), identity);
  }

  function sameShape(rec, entry) {
    if (rec.failed) return false; // Retry the real factory on the next snapshot.
    return isText(entry) ? rec.text : !rec.text && rec.handle.tag === entry.t;
  }

  function unavailable(container, entry) {
    const doc = container.ownerDocument;
    const svg = container.namespaceURI === 'http://www.w3.org/2000/svg';
    const node = svg ? doc.createElementNS(container.namespaceURI, 'g') : doc.createElement('span');
    node.setAttribute('data-dil-unavailable', '');
    if (!svg) node.textContent = entry.t === 'chart' || entry.t === 'pie-chart' ? '图表暂时不可用' : '组件暂时不可用';
    return { failed: true, node, key: entry.p?.key };
  }

  function patchChildren(container, records, entries, parentIdentity = 'root') {
    const next = [];
    const used = new Set();
    const plan = entries.map((entry, i) => {
      const key = entry.p?.key;
      const identity = parentIdentity + '/' + JSON.stringify([entry.t, key ?? i]);
      const candidate = key != null
        ? records.find(rec => !used.has(rec) && rec.key === key && sameShape(rec, entry))
        : records[i] && !used.has(records[i]) && records[i].key == null ? records[i] : null;
      const old = candidate && sameShape(candidate, entry) ? candidate : null;
      if (old) used.add(old);
      return { entry, i, identity, old };
    });
    // Remove filtered rows before positioning survivors. Otherwise a later iframe
    // is needlessly reinserted ahead of rows that are about to disappear, reloading it.
    for (const rec of records) if (!used.has(rec)) { release(rec); if (rec.node.parentNode === container) container.removeChild(rec.node); }
    plan.forEach(({ entry, i, identity, old }) => {
      let record = old;
      try {
        if (!record) record = create(entry);
        update(record, entry, identity);
      } catch {
        // Discard any partially updated handle and its listeners. Keep its
        // slot so the following unkeyed controls retain their DOM and focus.
        ctx.onComponentFailure?.(record ? 'update' : 'create');
        if (record) {
          release(record);
          if (record.node.parentNode === container) container.removeChild(record.node);
        }
        record = unavailable(container, entry);
      }
      next.push(record);
      const node = record.node;
      if (container.childNodes[i] !== node) {
        const before = container.childNodes[i] || null;
        if (typeof container.moveBefore === 'function' && node.isConnected && container.isConnected) {
          try { container.moveBefore(node, before); }
          catch { container.insertBefore(node, before); }
        } else container.insertBefore(node, before);
      }
      if (!old && !record.failed) {
        if (!isText(entry)) ctx.onMount?.(node, identity, entry.t);
      }
    });
    records.length = 0;
    records.push(...next);
  }

  return { patchChildren, release };
}
