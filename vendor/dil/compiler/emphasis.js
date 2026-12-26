'use strict';
const { Tokenizer } = require('marked');

// Classify punctuation as text only while matching star delimiters. Keep UTF-16
// offsets and Marked's masked code/link/escape spans; never rewrite user content.
const punctuationAsText = source => source.replace(/[\p{P}\p{S}]/gu,
  char => char === '*' || char === '_' ? char : 'a'.repeat(char.length));
const trailingStrongSpace = source => source.replace(/([^\s*])[ \t]+(?=\*{2}(?!\*))/g,
  match => match[0] + 'a'.repeat(match.length - 1));

/** Shared by native DIL text, static Markdown and the host's sanitized renderer.
 * Retain Marked's nesting and delimiter balancing while accepting model output
 * such as 正文**“重点”**后文. Underscores keep their identifier-safe default rules.
 */
function createMarkdownEmphasis(baseTokenizer = Tokenizer) {
  // Hosts may use a newer Marked release. Its delimiter regexes must be paired
  // with its own tokenizer, rather than the SDK's copy of the implementation.
  const baseEmStrong = baseTokenizer.prototype.emStrong;
  return {
    tokenizer: {
      /** @returns {false | {type: 'strong' | 'em', raw: string, text: string, tokens: any[]} | undefined} */
      emStrong(source, maskedSource, previousChar) {
        if (source[0] !== '*') return false;
        // Probe boundaries without recursively tokenizing candidates twice.
        const probe = Object.create(this);
        probe.lexer = { inlineTokens: () => [] };
        const match = (text, masked) => baseEmStrong.call(probe, text, masked, previousChar);
        const standard = match(source, maskedSource);
        const relaxedSource = punctuationAsText(source), relaxedMask = punctuationAsText(maskedSource);
        const relaxed = match(relaxedSource, relaxedMask);
        // A punctuation-adjacent closer must not consume the next emphasized span.
        let token = relaxed && (!standard || relaxed.raw.length < standard.raw.length) ? relaxed : standard;
        // Preserve the native renderer's tolerance for padding before closing **.
        if (!token && source.startsWith('**')) token = match(trailingStrongSpace(relaxedSource), trailingStrongSpace(relaxedMask));
        if (!token) return;
        const width = token.type === 'strong' ? 2 : 1;
        const raw = source.slice(0, token.raw.length), text = raw.slice(width, -width);
        return { type: token.type, raw, text, tokens: this.lexer.inlineTokens(text) };
      },
    },
  };
}

module.exports = { createMarkdownEmphasis };
