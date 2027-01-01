import { BEGIN, SIGNATURE } from './prompt.js';

const wrapper = 'code-block,.md-code-block,.ds-code-block,.code-block,.code-block-wrapper,[data-code-block],[data-testid="code-block"]';
const codeBody = '.md-code-block-code,.md-code-block-content,.code-block-body,.cm-content,.view-lines,[data-testid="code-block-content"]';
const skip = 'nav,aside,form,textarea,[contenteditable="true"],[data-iui],[data-thinking="true"],.ds-think-content,.ds-thinking-content';

const styles = `
  :host {display:block; min-width:0; max-width:100%; white-space:normal; text-align:start;
    font:400 14px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif; color:inherit}
  .bar {display:flex; align-items:center; gap:8px; justify-content:flex-end; margin:5px 0}
  .error {opacity:.8; font-size:13px}
  .notice {position:fixed; z-index:2147483001; left:50%; transform:translateX(-50%); bottom:24px;
    padding:8px 14px; border:1px solid color-mix(in srgb,currentColor 20%,transparent); border-radius:12px;
    color:CanvasText; background:Canvas; pointer-events:none; max-width:90vw; width:max-content}
  button {appearance:none; display:inline-flex; gap:6px; align-items:center; justify-content:center; flex:none;
    min-height:28px; padding:3px 10px; background:transparent; color:inherit; border:1px solid currentColor;
    border-color:color-mix(in srgb,currentColor 24%,transparent);
    font:500 12px/1.5 system-ui,sans-serif; border-radius:999px; cursor:pointer; white-space:nowrap}
  button:hover {background:color-mix(in srgb,currentColor 8%,transparent)}
  button:focus-visible {outline:2px solid currentColor; outline-offset:2px}
  button[role=switch] {height:32px; box-sizing:border-box; padding-inline:12px;
    color:CanvasText; background:color-mix(in srgb,Canvas 94%,transparent);
    backdrop-filter:blur(10px); transition:background-color .15s,border-color .15s}
  button[role=switch]:hover {background:color-mix(in srgb,CanvasText 8%,Canvas); border-color:color-mix(in srgb,CanvasText 42%,transparent)}
  button[role=switch]::before {content:""; height:7px; width:7px; border:1px solid currentColor; border-radius:50%}
  button[aria-checked=true]::before {background:currentColor}
  button[aria-checked=false] {color:color-mix(in srgb,CanvasText 70%,Canvas)}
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

let notice;
export function notify(message) {
  notice?.remove();
  const { host, shadow } = panel('notice');
  const status = document.createElement('span');
  status.className = 'notice';
  status.setAttribute('role', 'status');
  shadow.append(status);
  document.body.append(host);
  status.textContent = 'Intelligent UI · ' + message;
  notice = host;
  setTimeout(() => host.remove(), 4000);
}

export function createSwitch(toggle) {
  const { host, shadow, button } = panel('switch');
  host.style.cssText = 'position:fixed!important;z-index:2147483000!important;right:16px!important;bottom:16px;width:max-content!important;display:block!important';
  button.textContent = 'Intelligent UI';
  button.setAttribute('role', 'switch');
  button.addEventListener('click', toggle);
  shadow.append(button);
  let editor, composer, duet;
  // Both launchers work independently. Only the optional peer receives an
  // offset, never the page root or the styles of the rendered DIL components.
  function place() {
    if (!host.isConnected) return;
    const width = host.getBoundingClientRect().width || 128;
    const height = window.innerHeight;
    const rect = composer?.getBoundingClientRect();
    const input = editor?.getBoundingClientRect();
    const box = rect?.height && rect.height < height * .8 ? rect : input;
    const peer = duet?.isConnected && !duet.style.left;
    const panel = duet?.hasAttribute('data-duet-open');
    const right = panel && window.innerWidth >= 640 ? 472 : 16;
    host.style.setProperty('right', right + 'px', 'important');
    const gap = peer ? 40 : 0;
    let bottom = 16;
    if (!(panel && right === 16) && box?.height && box.right > window.innerWidth - right - width - 12
        && box.left < window.innerWidth - right && box.bottom > height - 48 - gap) {
      bottom = height - box.top + (box === input ? 36 : 12);
    }
    bottom = Math.max(8, Math.min(bottom, height - 40 - gap));
    if (peer) duet.style.setProperty('--duet-dock-bottom', bottom + 'px');
    let y = bottom + gap;
    if (duet?.isConnected && !peer) {
      const other = duet.getBoundingClientRect();
      if (other.right > window.innerWidth - right - width - 8 && other.left < window.innerWidth - right + 8
          && other.top < height - y + 8 && other.bottom > height - y - 40)
        y = Math.min(height - 40, height - other.top + 8);
    }
    host.style.setProperty('bottom', Math.max(8, y) + 'px', 'important');
  }
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
  window.addEventListener('pointerup', place);
  return {
    update(next, enabled) {
      if (!host.isConnected) document.body.append(host);
      const container = next?.closest('form,.chat-input,.composer,[data-chat-input],[data-testid="chat_input"]');
      if (next !== editor || container !== composer) {
        observer?.disconnect();
        editor = next;
        composer = container;
        if (editor) observer?.observe(editor);
        if (composer) observer?.observe(composer);
      }
      duet = document.getElementById('duet-userscript-host') || document.getElementById('duet-userscript-launcher');
      const ink = getComputedStyle(document.body).color.match(/\d+/g);
      host.style.colorScheme = ink ? (ink.slice(0, 3).reduce((sum, c) => sum + Number(c), 0) > 382 ? 'dark' : 'light') : 'light dark';
      button.setAttribute('aria-checked', String(enabled));
      place();
    },
    destroy() {
      observer?.disconnect();
      window.removeEventListener('pointerup', place);
      duet?.style.removeProperty('--duet-dock-bottom');
      host.remove();
    },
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
  let display = node.style.getPropertyValue('display');
  let priority = node.style.getPropertyPriority('display');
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
    rebind(next) {
      const original = source;
      show(true);
      node = next;
      display = node.style.getPropertyValue('display');
      priority = node.style.getPropertyPriority('display');
      show(original);
    },
    destroy() { show(true); host.remove(); },
  };
}

function codeText(code) {
  const lines = 'div,.cm-line,.view-line,.code-line,span.line,span[data-line]';
  const decoration = 'button,[role=button],.line-numbers-rows,.line-number,.hljs-ln-numbers,.code-block-decoration,.md-code-block-banner,.code-block-header';
  if (!code.querySelector('br,' + lines + ',' + decoration)) return code.textContent;
  const copy = code.cloneNode(true);
  copy.querySelectorAll(decoration).forEach(el => el.remove());
  copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  for (const line of [...copy.querySelectorAll(lines)].reverse()) {
    if (!line.textContent.endsWith('\n') && !line.nextSibling?.textContent.startsWith('\n')) line.append('\n');
  }
  return copy.textContent;
}

function getSource(code, outer) {
  const label = outer.querySelector('.md-code-block-language,.code-block-decoration,.code-block-language,[data-testid="code-block-language"]');
  const languages = [code, code.closest('pre'), outer, code.closest('[data-language],[data-lang]')].filter(Boolean).map(node =>
    node.dataset.language || node.dataset.lang || /(?:^|\s)(?:language-|lang-)([\w+-]+)/i.exec(node.className)?.[1]);
  if (label) languages.push(label.textContent.trim().split(/\s+/)[0]);
  const named = languages.some(lang => /^dil$/i.test(lang));
  if (!named && (languages.some(lang => lang && !/^(?:txt|text|plain|plaintext|unknown|auto)$/i.test(lang))
      || !code.textContent.includes(SIGNATURE))) return '';
  const text = codeText(code).replace(/^[\s\u200b\u2060]+/, prefix => prefix.replace(/[\u200b\u2060]/g, ''));
  // Keep the marker's newline so SDK locations match the original code block.
  if (text.trimStart().split('\n', 1)[0].trimEnd() === SIGNATURE) return text.replace(SIGNATURE, '');
  return named ? text : '';
}

function blocks(site, markers) {
  const result = new Map();
  const candidates = 'pre,code,[data-language="dil" i],[data-lang="dil" i],' + wrapper + ',' + codeBody;
  for (const outer of document.querySelectorAll(candidates)) {
    // A single fenced block may expose all three layers (language, pre, code).
    if (outer.parentElement?.closest(candidates) || outer.closest(skip)) continue;
    if (site.userContent(outer) || [...markers].some(marker => marker.contains(outer))) continue;
    if (outer.matches('code') && !outer.matches('.language-dil,[data-language="dil" i],[data-lang="dil" i]')
        && (!outer.closest(site.answer) || !outer.textContent.includes(SIGNATURE))) continue;
    const code = outer.querySelector('pre code') || outer.querySelector('code') || outer.querySelector(codeBody)
      || outer.querySelector('pre') || outer;
    if (code !== outer && (code.closest(skip) || site.userContent(code))) continue;
    const source = getSource(code, outer);
    if (source.trim()) result.set(outer, source);
  }
  return result;
}

const problems = {
  invalid_expression: '表达式语法错误',
  invalid_program: '声明冲突或程序语法错误',
  expression_failed: '表达式计算失败',
  memo_failed: '计算失败，部分结果不可用',
  attribute_failed: '组件属性计算失败',
  evaluation_failed: '界面计算失败',
  event_failed: '操作失败，已保留原状态',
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
  invalid_attribute_element: '控件属性不完整，已跳过',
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
  let retained = false;
  function diagnostic(event) {
    if (event.sourceVersion !== version || event.level === 'debug') return;
    const here = event.location ? `第 ${event.location.line} 行，第 ${event.location.column} 列 · ` : '';
    const message = problems[event.code];
    if (event.code === 'evaluation_recovered') calculation = '';
    else if (event.code === 'render_recovered') { runtime = ''; retained = false; }
    else if (event.code === 'render_recovery') retained = event.action === 'retained' && !event.streaming;
    else if (event.code === 'component_failed' && event.stage === 'read') runtime = '无法读取控件值';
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
    const problem = runtime || calculation || syntax;
    error.textContent = retained && problem && runtime !== problems.event_failed ? problem + '，保留上次结果' : problem;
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
    continueWith(next, source) {
      if (!running || !source.trimEnd().startsWith(text.trimEnd())) return false;
      node = next;
      box.rebind(next);
      return true;
    },
    update(source, status) {
      const changed = source !== text;
      // A stop button for a new question must not restart an old timeline.
      if (!changed && (status === signal || !running)) return;
      clearTimeout(timer);
      const stopped = signal === true && status === undefined;
      signal = status;
      if (changed) {
        retained = false;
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
      // A streaming highlighter may replace the entire pre tag. Only reuse a
      // live view for a continuation in exactly the same slot, never by text
      // alone across unrelated replies. Keep the iframe connected throughout.
      if (!node.isConnected && item.host.isConnected && item.continueWith) {
        const nextNode = item.host.nextElementSibling;
        if (code.has(nextNode) && !mounted.has(nextNode) && item.continueWith(nextNode, code.get(nextNode))) {
          mounted.delete(node);
          mounted.set(nextNode, item);
          continue;
        }
      }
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
