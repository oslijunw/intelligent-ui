'use strict';
const { parse } = require('./parser');

/** One message owns this cache. Never retain mutable compiler ASTs across passes. */
function createCompilationCache() {
  let prefix = '', nodes = [], parserOptions = '', previousSource = '', generatedSize = 0;
  const generated = new Map();
  const memoKeys = new Map(); let memoSize = 0, memoSequence = 0;
  const stats = { parsedCharacters: 0, reusedCharacters: 0, generatedNodes: 0, reusedNodes: 0 };
  return {
    generated, stats,
    memoKey(source) {
      if (memoKeys.has(source)) {
        const id = memoKeys.get(source); memoKeys.delete(source); memoKeys.set(source, id); return id;
      }
      const id = 'region:' + ++memoSequence;
      if (source.length > 262144) return id;
      while (memoSize + source.length > 262144 && memoKeys.size) {
        const oldest = memoKeys.keys().next().value; memoSize -= oldest.length; memoKeys.delete(oldest);
      }
      memoKeys.set(source, id); memoSize += source.length;
      return id;
    },
    remember(key, value) {
      const size = key.length + value.code.length;
      if (size > 524288) return;
      if (generated.has(key)) { generatedSize -= key.length + generated.get(key).code.length; generated.delete(key); }
      while (generatedSize + size > 524288 && generated.size) {
        const oldest = generated.keys().next().value;
        generatedSize -= oldest.length + generated.get(oldest).code.length; generated.delete(oldest);
      }
      generated.set(key, value); generatedSize += size;
    },
    parse(source, options) {
      const key = JSON.stringify([options.componentNames || [], !!options.renderSvgFences, !!options.literalSvg]);
      if (key !== parserOptions || !source.startsWith(prefix)) { prefix = ''; nodes = []; }
      if (key !== parserOptions || !source.startsWith(previousSource)) { generated.clear(); generatedSize = 0; }
      previousSource = source;
      parserOptions = key;
      const offset = prefix.length;
      stats.parsedCharacters += source.length - offset; stats.reusedCharacters += offset;
      const tail = parse(source, { ...options, startOffset: offset });
      const result = { ...tail, nodes: [...structuredClone(nodes), ...tail.nodes] };
      // Only clean, explicitly closed top-level elements seal a parser boundary.
      // Unfinished strings, fences, directives and repaired trees stay in the tail.
      if (!result.diagnostics.length) {
        let end = offset;
        for (const node of result.nodes) {
          if (node.type === 'element' && node.closed && !node.literalCode && !node.literalMath && Number.isInteger(node.end)) end = node.end;
        }
        if (end > offset) {
          prefix = source.slice(0, end);
          nodes = structuredClone(result.nodes.filter(node => node.pos < end));
        }
      }
      return result;
    },
  };
}

module.exports = { createCompilationCache };
