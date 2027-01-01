// A pair of plain-text delimiters survives Markdown and plain-text chat history.
export const BEGIN = '【IntelligentUI · DIL/1】';
export const END = '【/IntelligentUI】';
export const SIGNATURE = '// @intelligent-ui';

export const PROMPT = [
  BEGIN,
  __INTELLIGENT_UI_PROMPT__,
  '',
  '本会话的网页传输规则优先于上文的围栏要求。将需要渲染的 DIL 放进以 ```dil 开始、以 ``` 结束的独立代码块，块内第一行单独写 ' + SIGNATURE + '。网页会在渲染前移除这层围栏和标记。普通正文和代码示例保持原样，不加此标记。',
  END,
].join('\n');

export function hasPrompt(text) {
  const start = text.indexOf(BEGIN);
  return start >= 0 && text.indexOf(END, start + BEGIN.length) !== -1;
}
