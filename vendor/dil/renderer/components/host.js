/**
 * Host components — PascalCase tags the model can reference but not define.
 *
 * The compiler stamps each occurrence with `__resolutionId`; the server ships the
 * outcome in `appData.opGenui.componentResults[id] = { status, componentName }`.
 * A host widget mounts only when that indirection says `resolved` *and* the name is
 * registered here — the model cannot name its way into an arbitrary component.
 * Anything else renders a quiet placeholder.
 */
import { el, esc } from '../dom.js';
import { iconSvg } from '../icons.js';
import vocabulary from '../../compiler/components.js';

const HOST = {
  MemoryCite() {
    const node = el('span', 'dil-memory-cite');
    node.innerHTML = iconSvg('sparkles', 12) + '<span>记忆</span>';
    node.title = '这段回答引用了已保存的记忆';
    node.setAttribute('role', 'note');
    return { node, update() {} };
  },
};

export function defineHost(name, factory) {
  vocabulary.registerHostName(name);
  HOST[name] = factory;
}

export function createHostComponent(tag, props, ctx) {
  const id = props && props.__resolutionId;
  const result = id && ctx.componentResults ? ctx.componentResults[id] : null;
  const factory = vocabulary.lookupComponent(HOST, tag);
  if (factory && result && result.status === 'resolved' && typeof result.componentName === 'string'
      && result.componentName.toLowerCase() === tag.toLowerCase()) {
    const handle = factory(props, result);
    handle.node.setAttribute('data-d-resolution', id);
    return handle;
  }
  ctx.onMissingComponent?.(tag, result);
  if (/^[a-z]/.test(tag)) {
    const node = el('div', 'dil-widget-unresolved');
    const status = el('span', 'dil-caption');
    status.setAttribute('role', 'status');
    status.textContent = `不支持的标签：<${tag}>`;
    const content = el('div');
    node.append(status, content);
    return { node, childHost: content, update() {} };
  }
  const node = el('div', 'dil-widget dil-widget-unresolved');
  node.innerHTML =
    `<span class="dil-widget-icon">${iconSvg('layers', 16)}</span>` +
    `<span class="dil-widget-body"><b>${esc(tag)}</b><small>${!factory ? '宿主组件未注册' : result ? '组件状态：' + esc(result.status) : '宿主组件未就绪'}</small></span>`;
  const content = el('div');
  node.append(content);
  return { node, childHost: content, update() {} };
}
