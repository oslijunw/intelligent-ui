/** Layout: box / row / column / grid / card / divider / spacer. */
import { el, cls, space, length, justifyToken, applyCommon } from '../dom.js';

const count = (value, fallback = 1) => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 12 ? Number(value) : fallback;
const size = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? `${value}px`
  : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px|%|rem|em)$/.test(value) ? value : '';
function dimensions(node, p) {
  node.style.minWidth = size(p.minWidth);
  node.style.maxWidth = size(p.maxWidth);
  node.style.flexShrink = p.shrink === false ? '0' : '';
  node.style.aspectRatio = typeof p.aspectRatio === 'number' && p.aspectRatio > 0 && Number.isFinite(p.aspectRatio) ? String(p.aspectRatio)
    : typeof p.aspectRatio === 'string' && /^\s*\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\s*$/.test(p.aspectRatio)
      && p.aspectRatio.split('/').every(x => Number(x) > 0) ? p.aspectRatio : '';
}

/** The flex containers share one implementation; only the default direction differs. */
function flexBox(direction) {
  return (props) => {
    const node = el('div');
    function update(p) {
      applyCommon(node, p);
      node.className = cls(
        `dil-box dil-${direction}`,
        [p.border, 'dil-border'],
        [p.radius, `dil-radius-${p.radius}`],
        [p.background, `dil-bg-${p.background}`],
        [p.align, `dil-align-${p.align}`],
        [p.justify, `dil-justify-${justifyToken(p.justify)}`],
        [p.wrap, 'dil-wrap'],
        [p.flex, 'dil-flex'],
        [p.clip, 'dil-clip']
      );
      node.classList.toggle('iui-stack-sm', direction === 'row' && (p.stack === true || p.stack === 'sm'));
      node.classList.toggle('iui-stack-md', direction === 'row' && p.stack === 'md');
      node.style.gap = space(p.gap);
      node.style.padding = space(p.padding);
      node.style.flex = p.flex && p.flex !== true ? String(p.flex) : '';
      node.style.height = length(p.height);
      dimensions(node, p);
    }
    update(props);
    return { node, update };
  };
}

export default {
  box: flexBox('column'),
  column: flexBox('column'),
  row: flexBox('row'),

  grid(props) {
    const node = el('div', 'dil-grid');
    function update(p) {
      applyCommon(node, p);
      const weights = Array.isArray(p.columns) && p.columns.length >= 1 && p.columns.length <= 12
        && p.columns.every(x => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 100) ? p.columns : null;
      const cols = weights ? weights.length : count(p.columns, 2);
      // collapse to one column on narrow screens: auto-fit with a floor per column
      node.style.gridTemplateColumns = weights ? weights.map(x => `minmax(0, ${x}fr)`).join(' ')
        : p.rowHeight != null || p.responsive === false ? `repeat(${cols}, minmax(0, 1fr))`
        : `repeat(auto-fit, minmax(min(100%, max(160px, calc((100% - ${cols - 1} * var(--gap, 12px)) / ${cols}))), 1fr))`;
      node.style.gridAutoRows = size(p.rowHeight);
      node.style.height = size(p.height);
      node.classList.toggle('iui-grid-responsive', p.responsive !== false);
      dimensions(node, p);
      node.style.setProperty('--gap', space(p.gap) || '12px');
      node.style.gap = space(p.gap) || '12px';
    }
    update(props);
    return { node, update };
  },

  'grid-item'(props) {
    const node = el('div', 'dil-grid-item');
    function update(p) {
      applyCommon(node, p);
      node.style.gridColumn = p.span != null ? `span ${count(p.span)}` : '';
      node.style.gridRow = p.rowSpan != null ? `span ${count(p.rowSpan)}` : '';
    }
    update(props);
    return { node, update };
  },

  card(props) {
    const node = el('div');
    function update(p) {
      applyCommon(node, p);
      node.className = cls('dil-card', [p.background, `dil-bg-${p.background}`]);
      node.style.gap = space(p.gap);
      node.style.padding = space(p.padding);
      dimensions(node, p);
    }
    update(props);
    return { node, update };
  },

  divider(props) {
    const node = el('hr');
    function update(p) {
      applyCommon(node, p);
      node.className = cls('dil-divider', [p.color === 'subtle', 'dil-divider-subtle']);
    }
    update(props);
    return { node, update };
  },

  spacer(props) {
    const node = el('div', 'dil-spacer');
    return { node, update: (p) => applyCommon(node, p) };
  },
};
