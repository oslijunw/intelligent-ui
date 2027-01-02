// Prefer stable editor/role attributes. Repeated site markup stays in this table.
const sites = [
  {
    hosts: ['chat.deepseek.com'],
    deferAttachment: true,
    editScope: '[data-virtual-list-item-key]',
    editField: 'textarea.ds-textarea__textarea',
    editor: '#chat-input,textarea[placeholder*="DeepSeek" i],textarea.ds-scroll-area',
    send: '[data-testid="send-button"],.ds-icon-button--primary,.ds-button--primary',
    iconGroup: '.ds-button[role="button"],.ds-icon-button[role="button"]',
    user: '.ds-user-message,[data-testid="ds-user-message"]',
    message: '.ds-message,[data-testid="ds-message"]',
    answer: '.ds-assistant-message-main-content,.ds-assistant-message,[data-testid="ds-assistant-message"],.ds-markdown',
    conversation: /\/(?:a\/)?chat\/s\/([^/]+)/,
  },
  {
    hosts: ['chatgpt.com', 'chat.openai.com'],
    editor: '#prompt-textarea,[data-testid="prompt-textarea"]',
    send: '#composer-submit-button,[data-testid="send-button"]',
    user: '[data-message-author-role="user"]', answer: '[data-message-author-role="assistant"]',
    conversation: /\/c\/([^/]+)/,
  },
  {
    hosts: ['claude.ai'],
    editor: '[data-testid="chat-input"],[contenteditable="true"].ProseMirror,[data-testid="chat-input-ssr"]',
    send: '[data-testid="send-button"],button[aria-label*="Send message" i]',
    user: '[data-testid="user-message"]', answer: '.font-claude-message,[data-is-streaming]',
    conversation: /\/chat\/([^/]+)/,
  },
  {
    hosts: ['gemini.google.com'],
    editor: 'rich-textarea .ql-editor,.ql-editor[role="textbox"]',
    send: 'button.send-button,[data-test-id="send-button"]',
    user: 'user-query,.user-query-container', answer: 'model-response,message-content,.model-response-text',
    conversation: /\/(?:app|gem\/[^/]+)\/([^/]+)/,
  },
  {
    hosts: ['www.doubao.com', 'doubao.com'],
    editScope: '[data-testid="send_message"]',
    editField: '[data-testid="editing_message_content_input"]',
    editSend: '[data-testid="editing_message_content_confirm"]',
    editor: '[data-testid="chat_input_input"],#flow-end-msg-send-input,textarea.semi-input-textarea',
    send: '#flow-end-msg-send,[data-testid="chat_input_send_button"],[data-testid="chat_input_send_btn"]',
    deferInput: true,
    user: '[data-testid="send_message"]', answer: '[data-testid="receive_message"],.flow-markdown-body',
    conversation: /\/chat\/([^/]+)/,
  },
  {
    hosts: ['www.kimi.com', 'kimi.com', 'kimi.moonshot.cn', 'kimi.ai', 'www.kimi.ai'],
    editor: '.chat-input-editor,.chat-input [contenteditable="true"],[data-lexical-editor="true"]',
    send: '.send-button,.send-button-container,[data-testid="send-button"]',
    user: '.chat-content-item-user,.user-content', answer: '.chat-content-item-assistant,.markdown-container',
    conversation: /\/chat\/([^/]+)/,
  },
  {
    hosts: ['chat.qwen.ai', 'tongyi.aliyun.com', 'qianwen.com', 'www.qianwen.com', 'tongyi.com', 'www.tongyi.com'],
    editor: '#chat-input,.chat-input textarea,.message-input-textarea,textarea[placeholder*="千问"],[class*="chatInput"] [contenteditable="true"],[contenteditable="true"][data-placeholder*="千问"]',
    send: '.send-button,[class*="sendButton"],[class*="sendBtn"],.chat-prompt-send-button',
    user: '[class*="questionItem-"][data-msgid],.chat-user-message', answer: '.markdown-body,.qwen-markdown',
    conversation: /\/(?:c|chat|conversation|qianwen)\/([^/]+)/,
  },
  {
    hosts: ['yuanbao.tencent.com', 'hy.tencent.com'],
    editor: '.agent-dialogue__input .ql-editor,.ql-editor[contenteditable="true"],.agent-dialogue__input textarea',
    send: '.agent-dialogue__input__send,.agent-dialogue__input--send,.style__send-btn,.icon-send',
    user: '.agent-chat__bubble--human,.agent-chat__bubble--user', answer: '.agent-chat__bubble--ai,.hyc-content-md',
    conversation: /\/chat\/[^/]+\/([^/]+)/,
  },
  {
    hosts: ['chatglm.cn', 'www.chatglm.cn', 'chat.z.ai', 'chat.glm.ai'],
    editor: '#chat-input,#chat-prompt,.input-box textarea,.chat-input-editor',
    send: '.send-btn,.send-button,#send-message-button',
    user: '.user-message,.question-content', answer: '.markdown-body,.answer-content',
    conversation: /\/(?:c|chat|main\/alltoolsdetail)\/([^/]+)/,
  },
  {
    hosts: ['grok.com', 'www.grok.com'],
    editor: '.tiptap[contenteditable="true"],textarea[aria-label*="Grok" i],textarea[placeholder*="ask" i]',
    send: '[data-testid="send-button"],button[aria-label="Submit"]',
    user: '.message-bubble.bg-surface-l1,[data-testid="user-message"]', answer: '.response-content-markdown,.response-content',
    conversation: /\/(?:c|chat)\/([^/]+)/,
  },
  {
    hosts: ['www.perplexity.ai', 'perplexity.ai'],
    editor: '#ask-input,[data-lexical-editor="true"],textarea[placeholder*="ask" i]',
    send: 'button[aria-label="Submit"],[data-testid="submit-button"]',
    user: '[data-testid="query"],[data-testid="user-message"]', answer: '.prose,[data-testid="answer"]',
    conversation: /\/search\/([^/]+)/,
  },
];

const editable = 'textarea,[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]';
const excluded = '[data-iui],nav,aside,header,[role="search"],[role="dialog"],[aria-hidden="true"],[hidden],.monaco-editor,.cm-editor,pre';
const genericUser = '[data-message-author-role="user"],[data-testid="user-message"],[data-role="user"],[data-author="user"],[data-role="human"],.user-message,.message.user,.message.human,.chat-message-user';
const genericAnswer = '[data-message-author-role="assistant"],[data-testid="assistant-message"],[data-role="assistant"],[data-author="assistant"],.assistant-message,.message.assistant';
const sendSelector = '[data-testid="send-button"],[data-testid="send-message-button"],.send-button,.send-btn,[data-action="send"],#send-button,[aria-label="发送"],[aria-label="send" i]';
const buttonSelector = 'button,[role="button"],input[type="submit"]';
const labelledSend = /^(?:发送(?:消息|提问|问题)?|提交|send(?: message| prompt)?|submit(?: query)?|ask)(?:$|\s*[(（]|[ ⌘↵])/i;
const validId = value => value && !/^(?:new|create|chat|home|index|0|alltoolsdetail)$/i.test(value);
const buttonLabel = button => (button.getAttribute('aria-label') || button.title || button.textContent || '').trim();
const composerRoot = 'form,[data-chat-input],.chat-input,.composer,[data-testid="composer"],[data-testid="chat_input"]';
const fileCard = '[data-attachment-id],[data-file-id],[data-testid="attachment"],[data-testid="file-preview"],'
  + '[data-testid="file-item"],[data-testid="chat_input_file_item"],.attachment-item,.attachment-preview,.attachment-chip,.file-preview,.ds-file,'
  + '[aria-label*="移除附件"],[aria-label*="删除附件"],[aria-label*="移除文件"],[aria-label*="删除文件"],'
  + '[aria-label^="Remove attachment" i],[aria-label^="Remove file" i]';
const failedFile = '[data-upload-status="failed"],[data-upload-status="error"],[data-status="failed"],[data-status="error"]';
const unavailableFile = failedFile + ',[hidden],[aria-hidden="true"],[data-iui],nav,aside,[role="dialog"],[role="tooltip"]';

const pastedName = '[title$=".txt" i],[aria-label$=".txt" i],[data-file-name$=".txt" i],[data-file-type="txt" i],'
  + '[download$=".txt" i]';
const pasteCard = '.ds-animated-size-item,[tabindex="0"],button,[role="button"],li';
const pasteAction = /\.txt\s*(?:粘贴原文至输入框|粘貼原文至輸入框|paste (?:as (?:plain )?text|(?:original )?text (?:into|to) (?:the )?input(?: box)?))$/i;
const fileSize = /(?:txt|md|csv|pdf|json|docx?|xlsx?|pptx?)\s*(?:[·|,，-]\s*)?\d+(?:\.\d+)?\s*(?:[kmgt]i?)?b(?:\s*×)?$/i;

function hasFile(root, editor, beforePaste) {
  // A native picker can be hidden. Inspect selection counts only, never file contents.
  for (const input of root.querySelectorAll('input[type="file"]')) {
    if (input.files?.length && !input.disabled && !input.closest(failedFile + ',[data-iui],nav,aside,[role="dialog"]')) return true;
  }
  // Some clients turn a long paste into a file card with only a type and size.
  // Match that metadata together even when the name has been ellipsized.
  for (const el of root.querySelectorAll(fileCard + ',' + pastedName + ',' + pasteCard + ',div,span')) {
    if (el === editor || el.contains(editor) || el.closest(unavailableFile)) continue;
    const control = el.closest('button,label,[role="button"]');
    if (control && /上传|upload|attach files|选择文件/i.test(buttonLabel(control))) continue;
    // A newly created TXT preview may show a truncated name with no size.
    // A pre-existing link or the paste event alone is never enough.
    const added = beforePaste && !beforePaste.has(el);
    if (!(added && el.matches(pastedName)) && !el.matches(fileCard)) {
      let label = el.textContent.trim();
      if (label.length > 300 || el.querySelector('input[type="file"]')) continue;
      if (el.querySelector(unavailableFile)) {
        const visible = el.cloneNode(true);
        visible.querySelectorAll(unavailableFile).forEach(node => node.remove());
        label = visible.textContent.trim();
      }
      // DeepSeek exposes the filename and a restore action before sending.
      // Only the history card includes the file size. A name alone must be
      // inside a newly pasted control, never in surrounding text or a link.
      const preview = el.matches(pasteCard) && !el.closest('a[href]') && !el.querySelector('a[href]')
        && (pasteAction.test(label) || (added && /\.txt$/i.test(label)));
      if ((!preview && !fileSize.test(label)) || /支持格式|maximum|上限/i.test(label)
          || (!preview && /上传|upload/i.test(label))) continue;
    }
    if (el.closest('textarea,[contenteditable="true"]') && !el.closest('[contenteditable="false"]')) continue;
    if (getComputedStyle(el).visibility === 'hidden') continue;
    let node = el;
    while (node && node !== root && getComputedStyle(node).display !== 'none') node = node.parentElement;
    if (node === root) return true;
  }
  return false;
}

function route(site) {
  const url = new URL(location.href);
  const parts = url.hash.match(/^#!?(\/[^?]*)(?:\?(.*))?$/);
  const path = (parts?.[1] || url.pathname).replace(/\/+$/, '');
  const params = parts ? new URLSearchParams(parts[2]) : url.searchParams;
  for (const key of ['conversation_id', 'conversationId', 'chat_id', 'chatId', 'session_id', 'sessionId', 'threadId', 'thread_id', 'cid']) {
    const value = params.get(key);
    if (validId(value)) return key + '/' + value;
  }
  const match = path.match(site?.conversation || /\/(?:app|c|chats?|conversations?|sessions?|threads?|room|s|t)\/([^/]+)$/i);
  if (validId(match?.[1])) return path;
  const root = document.querySelector('main[data-conversation-id],main[data-chat-id],[role="log"][data-thread-id],[data-chat-id][aria-current="true"]');
  const id = root?.dataset.conversationId || root?.dataset.chatId || root?.dataset.threadId;
  return validId(id) ? 'dom/' + id : '';
}

export function adapter() {
  const site = sites.find(row => row.hosts.includes(location.hostname));
  const explicitUser = [site?.user, genericUser].filter(Boolean).join(',');
  const user = [site?.message, explicitUser].filter(Boolean).join(',');
  const answer = [site?.answer, genericAnswer].filter(Boolean).join(',');
  const send = [site?.send, sendSelector].filter(Boolean).join(',');
  function editScope(node) {
    if (!site?.editScope || !node) return null;
    const scope = node.closest(site.editScope);
    return scope?.querySelector(site.editField) ? scope : null;
  }
  function userContent(node) {
    // DeepSeek reuses .ds-message for both roles. Its markdown wrapper can
    // disappear while the assistant is still streaming a code block.
    if (node.closest(explicitUser)) return true;
    const message = site?.message && node.closest(site.message);
    if (!message || node.closest(answer) || message.querySelector(answer)) return false;
    // Some streamed replies expose only the site's native code toolbar.
    const block = node.closest('.md-code-block,.ds-code-block');
    return !block?.querySelector('.md-code-block-banner,.md-code-block-language');
  }
  function attachmentRoot(editor) {
    const edit = editScope(editor);
    if (edit) return editor.closest('.ds-textarea') || edit;
    // A paste preview can sit beside the form. Enter doesn't require a
    // recognizable send icon. Stop before another editor or the transcript.
    let root;
    const controls = [send, site?.iconGroup].filter(Boolean).join(',');
    const form = editor.closest('form');
    const known = site && editor.closest(site.editor);
    for (let node = editor.parentElement, n = 0; node && node !== document.body && n < 14; node = node.parentElement, n++) {
      if (node.matches('nav,aside,article,[role="log"]')
          || node.querySelector(user + ',' + answer + ',[data-message-id],[data-msg-id],[role="log"],.chat-message,.message')
          || [...node.querySelectorAll('form')].some(other => other !== form)
          || [...node.querySelectorAll(editable)].some(other => !editor.contains(other) && usable(other))) break;
      if (known || node.matches(composerRoot) || node.querySelector(controls)
          || [...node.querySelectorAll(buttonSelector)].some(b => labelledSend.test(buttonLabel(b)))) root = node;
      if (node.matches('main,[role="main"]') || (form && node === form.parentElement)) break;
    }
    return root;
  }
  function beforePaste(editor) {
    const root = attachmentRoot(editor);
    return new WeakSet(root?.querySelectorAll(pastedName + ',' + pasteCard) || []);
  }
  function hasAttachment(editor, before) {
    const root = attachmentRoot(editor);
    return Boolean(root && hasFile(root, editor, before));
  }
  function deferInput(editor) {
    return site?.deferInput || !editor.matches('textarea')
      || (site?.deferAttachment && !editor.value.replace(/[\s\u200b\u2060\ufeff]/g, ''));
  }
  function usable(node, editing = false) {
    if (!node.matches(editable) || node.matches(':disabled,[readonly],[aria-disabled="true"],[aria-readonly="true"]')
        || node.closest(excluded + ',' + answer) || (!editing && (node.closest(user) || editScope(node)))) return false;
    const label = [node.id, node.getAttribute('placeholder'), node.getAttribute('aria-label'), node.getAttribute('data-placeholder')].join(' ');
    if (/\b(comment|feedback|rename|filter|title)\b|搜索历史|搜索对话|反馈|评论|重命名/i.test(label)) return false;
    if (!(site && node.closest(site.editor)) && /\bsearch\b|搜索/i.test(label)) return false;
    if (getComputedStyle(node).visibility === 'hidden') return false;
    for (let parent = node; parent && parent !== document.body; parent = parent.parentElement) {
      if (getComputedStyle(parent).display === 'none') return false;
    }
    return true;
  }
  function composer(target) {
    // The bottom composer stays mounted while an earlier message is edited.
    // Resolve the editor from the event, including clicks on a sibling button.
    const edit = editScope(target);
    if (edit) {
      const field = edit.querySelector(site.editField);
      const editor = field.matches(editable) ? field : field.querySelector(editable);
      return editor && usable(editor, true) ? editor : null;
    }
    const area = target?.closest(composerRoot);
    const candidates = [...document.querySelectorAll(editable)].filter(node => usable(node));
    if (area) {
      const local = candidates.filter(node => node.closest(composerRoot) === area);
      if (local.length === 1 && site && local[0].closest(site.editor)) return local[0];
    }
    if (site) {
      // The test id sometimes lives on the wrapper rather than the editable.
      const primary = candidates.filter(node => node.closest(site.editor));
      if (primary.length) return primary.find(node => node.contains(document.activeElement)) || primary.at(-1);
    }
    // Unknown hosts require explicit opt-in, plus evidence that this is a chat editor.
    return candidates.reverse().find(node => {
      const label = [node.id, node.className, node.getAttribute('placeholder'), node.getAttribute('aria-label'),
        node.getAttribute('data-placeholder')].join(' ');
      return /chat|prompt|ask\b|message|composer|对话|提问|询问|消息|聊聊|问我|发给/i.test(label)
        || node.closest('[data-chat-input],.chat-input,.composer,[data-testid*="composer"]')
        || node.closest('form')?.querySelector(send)
        || (site && candidates.length === 1 && node.matches('textarea,.ProseMirror,.ql-editor,[role="textbox"]'))
        || (candidates.length === 1 && [...node.parentElement.querySelectorAll(buttonSelector)]
          .some(button => button.matches(send) || labelledSend.test(buttonLabel(button))));
    });
  }
  function isSend(target, editor) {
    const button = target.closest(send + ',' + buttonSelector);
    if (!button || button.closest('[data-iui],[aria-disabled="true"],:disabled,nav,aside,' + answer)) return false;
    const edit = editScope(editor);
    if (editScope(button) !== edit || (!edit && button.closest(user))) return false;
    const label = buttonLabel(button);
    if (/stop|cancel|停止|取消|录音|voice|dictat|上传|附件|attach|移除|删除|remove file/i.test(label)
        || target.closest(fileCard)
        || /stop/.test(button.dataset.testid || '') || button.matches('.stop,.disabled,[class*="--disabled"]')) return false;
    const form = editor.closest('form');
    if (form && button.closest('form') && button.closest('form') !== form) return false;
    if (button.closest('[role="search"],[role="dialog"]')) return false;
    if (edit) return site.editSend ? button.matches(site.editSend) : labelledSend.test(label);
    // DeepSeek also uses an unlabelled icon after the attachment button.
    const icon = !label && site?.iconGroup && button.matches(site.iconGroup);
    if (!icon && !target.closest(send) && !labelledSend.test(label)
        && !(form && button.form === form && button.type === 'submit')) return false;
    const region = editor.closest(composerRoot);
    const targetRegion = button.closest(composerRoot);
    if (region && targetRegion) {
      if (region !== targetRegion) return false;
      if (!icon || button.matches(send)) return true;
    }
    if ((button.form && button.form === form) || (!icon && button.parentElement === editor.parentElement)) return true;
    let parent = editor.parentElement;
    for (let n = 0; parent && parent !== document.body && n < 7; n++, parent = parent.parentElement) {
      if (!parent.contains(button)) continue;
      if (!icon || button.matches(send)) return true;
      const group = parent.querySelectorAll(site.iconGroup);
      return group.length > 1 && group[group.length - 1] === button;
    }
    return false;
  }
  // Prefer per-reply indicators. The global stop button applies only to the
  // latest reply, so reading an old conversation never holds its clocks open.
  function streaming(node, latestBlock) {
    const signal = node.closest('[data-is-streaming],[data-streaming],[data-message-status],.result-streaming');
    if (signal) {
      const state = signal.dataset.isStreaming ?? signal.dataset.streaming ?? signal.dataset.messageStatus;
      if (signal.classList.contains('result-streaming') || /^(true|1|streaming|generating|in_progress)$/i.test(state)) return true;
      if (/^(false|0|done|complete|completed|finished|stopped)$/i.test(state)) return false;
    }
    const reply = node.closest(answer);
    const busy = reply?.closest('[aria-busy]')?.getAttribute('aria-busy');
    if (busy === 'true' || busy === 'false') return busy === 'true';
    if (!latestBlock) return;
    const last = [...document.querySelectorAll(answer)].at(-1);
    if (last && !last.contains(node) && !reply?.contains(last)) return;
    const stop = document.querySelector('[data-testid="stop-button"],[data-testid="stop-generation"],'
      + '[data-testid="chat_input_stop_button"],.send-button-container.stop,button.stop-button,'
      + '[aria-label^="Stop generating" i],[aria-label^="Stop response" i],[aria-label="Stop streaming" i],'
      + '[aria-label^="停止生成"],[aria-label^="停止回答"],[aria-label^="停止输出"]');
    if (stop && !stop.closest('[hidden],[aria-hidden="true"],[data-iui],nav,aside')
        && getComputedStyle(stop).display !== 'none' && getComputedStyle(stop).visibility !== 'hidden') return true;
  }
  return { known: Boolean(site), user, answer, userContent, composer, beforePaste, hasAttachment, isSend, deferInput, streaming, conversation: () => route(site) };
}

export function readEditor(node) {
  return node.matches('textarea') ? node.value : node.innerText ?? node.textContent;
}

// Use the native value setter so controlled textareas see the input. In rich editors
// insert at the end through the editor's selection, preserving mentions and pills.
export function editEnd(node, text, from) {
  const original = readEditor(node);
  const start = from ?? original.length;
  const value = original.slice(0, start) + text;
  if (node.matches('textarea')) {
    if (node.maxLength >= 0 && value.length > node.maxLength) return false;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(node, value);
    node.setSelectionRange(value.length, value.length);
  } else {
    node.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(node);
    if (from == null) range.collapse(false);
    else {
      // Only remove the injected suffix. Never replace a rich draft with plain text.
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let leaf;
      while ((leaf = walker.nextNode())) {
        const offset = leaf.data.indexOf(original.slice(start).trimStart().split('\n')[0]);
        if (offset < 0) continue;
        range.setStart(leaf, leaf.data.slice(0, offset).endsWith('\n\n') ? offset - 2 : offset);
        break;
      }
      if (!leaf) return false;
    }
    selection.removeAllRanges();
    selection.addRange(range);
    if (document.execCommand?.(text ? 'insertText' : 'delete', false, text)) return true;
    range.deleteContents();
    if (text) range.insertNode(document.createTextNode(text));
    selection.collapseToEnd();
  }
  node.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true,
    inputType: text ? 'insertText' : 'deleteContentBackward', data: text || null }));
  return true;
}
