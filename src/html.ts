import type { ComponentHandle } from './policy';
import { applyCommon } from '../vendor/dil/renderer/dom.js';

type Factory = (props: Record<string, any>, context: any) => ComponentHandle;

// A small compatibility vocabulary, not an arbitrary HTML/attribute renderer.
const textTags = ['div', 'span', 'p', 'b', 'strong', 'i', 'em', 'small', 'sub', 'sup'] as const;
export const htmlComponentNames = Object.freeze([...textTags, 'br', 'hr', 'img', 'a', 'ul', 'ol', 'li']);

export function htmlFactories(doc: Document, factories: Record<string, Factory>): Record<string, Factory> {
  const result: Record<string, Factory> = {};
  for (const tag of textTags) {
    result[tag] = props => {
      const node = doc.createElement(tag);
      if (tag === 'p') node.className = 'dil-text';
      const update = (next: Record<string, any>) => applyCommon(node, next);
      update(props);
      return { node, update };
    };
  }
  result.br = () => ({ node: doc.createElement('br'), childHost: null, update() {} });
  // Resolve targets at invocation time so explicit host overrides stay effective.
  const alias = (target: string, extra: Record<string, any> = {}): Factory => (props, context) => {
    const handle = factories[target]({ ...props, ...extra }, context);
    return { ...handle, update: next => handle.update({ ...next, ...extra }) };
  };
  result.hr = alias('divider');
  result.img = alias('image');
  result.a = alias('link');
  result.ul = alias('list', { marker: 'bullet' });
  result.ol = alias('list', { marker: 'number' });
  result.li = alias('list-item');
  return result;
}
