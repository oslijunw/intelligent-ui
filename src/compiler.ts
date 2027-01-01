import type { Tree } from './policy';
import compiler from '../vendor/dil/compiler/index.js';
import { extractAppBlocks } from './appblocks';
import type { AppBlockSource } from './appblocks';

export interface Compilation {
  protocolVersion: number;
  code: string;
  constants: Record<string, unknown>;
  appData: Record<string, any>;
  stateKeys: string[];
  fallbackMarkdown: string;
  proseMarkdown: string;
  requiredComponents: string[];
  diagnostics: { code: string; action?: string; stage?: string; line: number; column: number }[];
  appBlocks: AppBlockSource[];
  /** Original Markdown, only when parsing found no executable or rich nodes. */
  staticMarkdown?: string;
  staticTree?: Tree;
  deferred?: boolean;
}


/** JSON documents are literal data, including quoted DIL/AppBlock source. */
function literalJson(source: string, streaming: boolean): string | undefined {
  const text = source.trimStart();
  if (!/^[{[]/.test(text)) return;
  let complete = false;
  try { const value = JSON.parse(text); complete = value !== null && typeof value === 'object'; } catch { /* May still be streaming. */ }
  if (!complete) {
    const object = /^\{\s*"(?:[^"\\]|\\[\s\S])*"\s*:/.test(text)
      || (streaming && /^\{\s*(?:"|$)/.test(text));
    const array = /^\[\s*(?:[\[\{"\d-]|true\b|false\b|null\b|$)/.test(text);
    if (!object && !array) return;
    // A JSON-looking prefix followed by prose or UI remains a normal DIL message.
    // In particular, do not consume Markdown links such as [1](https://...).
    let depth = 0, quoted = false, escaped = false;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') quoted = false;
      } else if (char === '"') quoted = true;
      else if (char === '{' || char === '[') depth++;
      else if (char === '}' || char === ']') {
        if (--depth === 0) { if (text.slice(i + 1).trim()) return; break; }
      }
    }
  }
  const fence = '`'.repeat(Math.max(3, ...(source.match(/`+/g) ?? []).map(run => run.length + 1)));
  return `${fence}json\n${source}\n${fence}`;
}

function staticCompilation(source: string, diagnostics: Compilation['diagnostics'] = []): Compilation {
  return { protocolVersion: 1, code: '', constants: {}, appData: {}, stateKeys: [], requiredComponents: [],
    fallbackMarkdown: source, proseMarkdown: source, diagnostics, appBlocks: [], staticMarkdown: source };
}

type CompileOptions = { preserveMarkdown?: boolean; streaming?: boolean; componentNames?: string[]; renderSvgFences?: boolean; skipStaticProgram?: boolean; staticLayout?: boolean };

/** Standalone compilation remains stateless; live messages own their own cache. */
export function compileSource(source: string, options: CompileOptions = {}): Compilation {
  return compileMessage(source, options, compiler.compile);
}

export function createMessageCompiler() {
  const session = compiler.createCompiler();
  return { compile: (source: string, options: CompileOptions = {}) => compileMessage(source, options,
    (text: string, settings: object) => session.compile(text, { ...settings, memoize: true })), stats: session.stats };
}

function compileMessage(source: string, options: CompileOptions, compile: (source: string, options: any) => any): Compilation {
  if (typeof source !== 'string') throw new TypeError('Message text must be a string');
  if (source.length > 131072) throw new RangeError('Intelligent UI source exceeds 128 KiB');
  if (options.renderSvgFences !== undefined && typeof options.renderSvgFences !== 'boolean') throw new TypeError('renderSvgFences must be a boolean');
  const literal = literalJson(source, Boolean(options.streaming));
  if (literal !== undefined) return options.skipStaticProgram && options.preserveMarkdown ? staticCompilation(literal)
    : { ...compile(literal, options), appBlocks: [], staticMarkdown: literal } as unknown as Compilation;
  const extracted = extractAppBlocks(source);
  const checkProse = options.skipStaticProgram && !extracted.blocks.length &&
    (options.preserveMarkdown || /[\\$]/.test(source));
  const parsed = checkProse ? compiler.parse(extracted.source, options) : undefined;
  const staticMarkdown = parsed && (options.preserveMarkdown || parsed.nodes.some((n: any) => n.literalMath))
    && parsed.nodes.every((node: any) => node.type === 'text' || node.literalCode === true || node.literalMath !== undefined)
    && parsed.diagnostics.every((diagnostic: any) => ['unterminated_code_fence', 'unterminated_math'].includes(diagnostic.code)) ? source : undefined;
  if (options.skipStaticProgram && staticMarkdown !== undefined) return staticCompilation(staticMarkdown, parsed!.diagnostics);
  const lineStarts = [0];
  for (let index = 0; index < source.length; index++) if (source[index] === '\n') lineStarts.push(index + 1);
  const sourceLocation = (offset: number) => {
    const original = extracted.originalOffset(offset);
    let low = 0, high = lineStarts.length;
    while (low + 1 < high) { const middle = (low + high) >>> 1; if (lineStarts[middle] <= original) low = middle; else high = middle; }
    return { line: low + 1, column: original - lineStarts[low] + 1 };
  };
  const result = compile(extracted.source, { ...options, sourceLocation }) as unknown as Compilation;
  if (extracted.blocks.length) {
    const offsetOf = (text: string, line: number, column: number) => {
      let offset = 0; for (let i = 1; i < line; i++) { const next = text.indexOf('\n', offset); if (next < 0) return text.length; offset = next + 1; }
      return offset + Math.max(0, column - 1);
    };
    result.diagnostics = result.diagnostics.map(diagnostic => {
      return { ...diagnostic, ...sourceLocation(offsetOf(extracted.source, diagnostic.line, diagnostic.column)) };
    });
  }
  return { ...result, appBlocks: extracted.blocks, staticMarkdown };
}
