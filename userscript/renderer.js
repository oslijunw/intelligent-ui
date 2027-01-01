import { BEGIN, SIGNATURE } from './prompt.js';

const wrapper = 'code-block,.md-code-block,.code-block,.code-block-wrapper,[data-code-block],[data-testid="code-block"]';
const skip = 'nav,aside,form,textarea,[contenteditable="true"],[data-iui],[data-thinking="true"],.ds-think-content';

const styles = `
  :host {display:block; min-width:0; max-width:100%; white-space:normal; text-align:start;
    font:400 14px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif; color:inherit}
  .bar {display:flex; align-items:center; gap:8px; justify-content:flex-end; margin:5px 0}
  .error {opacity:.8; font-size:13px}
  button {appearance:none; display:inline-flex; gap:6px; align-items:center; justify-content:center; flex:none;
    min-height:28px; padding:3px 10px; background:transparent; color:inherit; border:1px solid currentColor;
    border-color:color-mix(in srgb,currentColor 24%,transparent);
    font:500 12px/1.5 system-ui,sans-serif; border-radius:999px; cursor:pointer; white-space:nowrap}
  button:hover {background:color-mix(in srgb,currentColor 8%,transparent)}
  button:focus-visible {outline:2px solid currentColor; outline-offset:2px}
  button[role=switch] {min-height:32px; padding-inline:12px}
  button[role=switch]::before {content:""; height:7px; width:7px; border:1px solid currentColor; border-radius:50%}
  button[aria-checked=true]::before {background:currentColor}
  button[aria-checked=false] {opacity:.65}
  .question {font:inherit; white-space:pre-wrap; overflow-wrap:anywhere}
  .view {min-width:0; overflow-wrap:anywhere; margin:6px 0 12px}
  [hidden] {display:none!important}
`;

function panel(kind) {
  const host = document.createElement('div');
  host.dataset.iui = kind;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = styles;
  shadow.append(style);
  const button = document.createElement('button');
  button.type = 'button';
  return { host, shadow, button };
}

export function createSwitch(toggle) {
  const { host, shadow, button } = panel('switch');
  host.style.cssText = 'position:fixed;z-index:2147483000;right:16px;bottom:16px;width:max-content';
  button.textContent = 'Intelligent UI';
  button.setAttribute('role', 'switch');
  button.addEventListener('click', toggle);
  shadow.append(button);
  return {
    update(editor, enabled) {
      if (!editor) { host.remove(); return; }
      if (!host.isConnected) document.body.append(host);
      const rect = editor.getBoundingClientRect();
      // Stay outside the composer. The menu is available on narrow screens.
      const room = window.innerWidth - rect.right;
      host.style.display = room < 162 ? 'none' : 'block';
      host.style.bottom = Math.max(16, window.innerHeight - rect.bottom) + 'px';
      button.setAttribute('aria-checked', String(enabled));
    },
    destroy() { host.remove(); },
  };
}

// The page retains ownership of its nodes, including streaming updates and copy
// handlers. Only change their visibility, restoring any original inline style.
function replacement(node, kind) {
  const { host, shadow, button } = panel(kind);
  const bar = document.createElement('div');
  bar.className = 'bar';
  const error = document.createElement('span');
  error.className = 'error';
  error.setAttribute('role', 'status');
  bar.append(error, button);
  const content = document.createElement('div');
  content.className = kind === 'prompt' ? 'question' : 'view';
  shadow.append(bar, content);
  node.before(host);
  const display = node.style.getPropertyValue('display');
  const priority = node.style.getPropertyPriority('display');
  let source = false;
  function show(original) {
    source = original;
    if (original) node.style.setProperty('display', display, priority);
    else node.style.setProperty('display', 'none', 'important');
    content.hidden = original;
    button.textContent = kind === 'prompt' ? (original ? '收起提示词' : '查看提示词') : (original ? '预览' : '源码');
    button.setAttribute('aria-expanded', String(kind === 'prompt' ? original : !original));
  }
  button.onclick = () => show(!source);
  show(false);
  return {
    host, content, error, show,
    destroy() { show(true); host.remove(); },
  };
}

function codeText(code) {
  if (!code.querySelector('br,.cm-line,.view-line,div,button')) return code.textContent;
  const copy = code.cloneNode(true);
  copy.querySelectorAll('button,[role=button],.line-numbers-rows,.code-block-decoration,.md-code-block-banner').forEach(el => el.remove());
  copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  copy.querySelectorAll('div,.cm-line,.view-line').forEach(line => line.append('\n'));
  return copy.textContent;
}

function getSource(code, outer) {
  const label = outer.querySelector('.md-code-block-language,.code-block-decoration,.code-block-language,[data-testid="code-block-language"]');
  const languages = [code, code.closest('pre'), outer].filter(Boolean).map(node =>
    node.dataset.language || node.dataset.lang || /(?:^|\s)(?:language-|lang-)([\w+-]+)/i.exec(node.className)?.[1]);
  const named = languages.some(lang => /^dil$/i.test(lang)) || /^dil(?:\s|$)/i.test(label?.textContent.trim() || '');
  if (!named && (languages.some(lang => lang && !/^(?:txt|text|plain|plaintext|unknown|auto)$/i.test(lang))
      || !code.textContent.trimStart().startsWith(SIGNATURE))) return '';
  const text = codeText(code);
  // Keep the marker's newline so SDK locations match the original code block.
  if (text.trimStart().startsWith(SIGNATURE)) return text.replace(SIGNATURE, '');
  return named ? text : '';
}

function blocks(site, markers) {
  const result = new Map();
  const checked = new Set();
  for (const node of document.querySelectorAll('pre,code.language-dil,code[data-language="dil"],' + wrapper)) {
    const outer = node.closest(wrapper) || node.closest('pre') || node;
    if (checked.has(outer)) continue;
    checked.add(outer);
    if (outer.closest(skip + ',' + site.user) || [...markers].some(marker => marker.contains(outer))) continue;
    const code = outer.querySelector('pre code,.md-code-block-code,.cm-content')
      || outer.querySelector('code') || outer.querySelector('pre') || outer;
    const source = getSource(code, outer);
    if (source.trim()) result.set(outer, source);
  }
  return result;
}

const problems = {
  invalid_expression: '表达式语法错误',
  expression_failed: '表达式计算失败',
  memo_failed: '计算失败，部分结果不可用',
  attribute_failed: '组件属性计算失败',
  evaluation_failed: '界面计算失败',
  event_failed: '操作执行失败',
  timeline_frame_failed: '动画计算失败，已暂停',
  render_timeout: '交互脚本执行超时',
  sandbox_quarantined: '交互脚本多次超时，已停止',
  sandbox_start_failed: '交互环境启动失败',
  'sandbox-unavailable': '交互环境启动失败',
  'sandbox-error': '交互环境异常',
  worker_command_failed: '交互指令执行失败',
  'compile-error': '界面编译失败',
  'render-error': '界面计算失败',
  'unsupported-tag': '不支持该组件',
  'host-component-unavailable': '组件不可用',
  invalid_statement: '声明语法错误，已跳过',
  unsupported_statement_scope: '此处不支持该语句，已跳过',
  scoped_hook: '请将 Hook 声明移到条件或循环外',
  invalid_text_attribute: '文字属性无效，已跳过',
  invalid_each_binding: '循环变量无效，已跳过',
};

function createView(node, sdk, id, followUp) {
  const box = replacement(node, 'render');
  const { content, error } = box;
  let view, timer, text, signal, running, version = 0;
  let syntax = '', calculation = '', runtime = '';
  function diagnostic(event) {
    if (event.sourceVersion !== version || event.level === 'debug') return;
    const here = event.location ? `第 ${event.location.line} 行，第 ${event.location.column} 列 · ` : '';
    const message = problems[event.code];
    if (event.code === 'evaluation_recovered') calculation = '';
    else if (event.code === 'render_recovered') runtime = '';
    else if (event.phase === 'compile' && !event.streaming) {
      if (message) syntax ||= here + message;
      else if (/^(?:invalid_|unclosed_|unterminated_|malformed_|mismatched_)/.test(event.code)) {
        syntax ||= here + '界面代码不完整';
      }
    } else if (event.code === 'memo_failed' || event.code === 'attribute_failed' || event.code === 'expression_failed') {
      calculation ||= here + message;
    } else if (message) runtime = here + message;
    else return;
    // Only the user's source toggle changes visibility, including on failure.
    error.textContent = runtime || syntax || calculation;
  }
  function display(streaming) {
    if (!node.isConnected) return;
    running = streaming;
    try {
      if (!view) view = sdk().mount(content, {
        mode: 'rich', renderStrategy: 'progressive', appBlocks: false,
        // No authenticated site resources or external media from arbitrary output.
        resolveAsset() { throw new Error('外部资源已停用'); },
        markdownRenderer(target, value) { target.textContent = value; },
        onAction(action) {
          if (!node.isConnected || action.signal.aborted || action.type !== 'continue_conversation') return;
          error.textContent = followUp(action) ? '' : '无法填入对话';
        },
        onDiagnostic: diagnostic,
      });
      view.update({ messageId: id, text, streaming });
    } catch { error.textContent = '渲染失败'; }
  }
  return {
    ...box,
    update(source, status) {
      const changed = source !== text;
      // A stop button for a new question must not restart an old timeline.
      if (!changed && (status === signal || !running)) return;
      clearTimeout(timer);
      const stopped = signal === true && status === undefined;
      signal = status;
      if (changed) {
        syntax = calculation = runtime = error.textContent = '';
        text = source;
        version++;
      }
      if (status === false || stopped) {
        if (changed || running) display(false);
      } else {
        if (changed || !running) display(true);
        // Without an explicit signal, settle after a quiet interval. Later
        // revisions continue on the same mount, including its named state.
        if (status === undefined) timer = setTimeout(() => display(false), 1500);
      }
    },
    destroy() { clearTimeout(timer); view?.destroy(); box.destroy(); },
  };
}

export function renderer(site, sdk, followUp) {
  const mounted = new Map();
  let next = 0;
  function sync(markers) {
    const code = blocks(site, markers);
    for (const [node, item] of mounted) {
      if (!node.isConnected || !item.host.isConnected || (!code.has(node) && !markers.has(node))) {
        item.destroy();
        mounted.delete(node);
      }
    }
    for (const node of markers) {
      if (!mounted.has(node)) mounted.set(node, replacement(node, 'prompt'));
      const item = mounted.get(node);
      const question = node.textContent.split(BEGIN)[0].trimEnd();
      if (item.content.textContent !== question) item.content.textContent = question;
    }
    const last = [...code.keys()].at(-1);
    for (const [node, text] of code) {
      if (!mounted.has(node)) mounted.set(node, createView(node, sdk, 'iui-' + (++next), followUp));
      mounted.get(node).update(text, site.streaming(node, node === last));
    }
  }
  function destroy() {
    mounted.forEach(item => item.destroy());
    mounted.clear();
  }
  return { sync, destroy };
}
