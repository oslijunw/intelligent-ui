import { BEGIN, END, PROMPT, hasPrompt } from './prompt.js';
import { editEnd, readEditor } from './adapters.js';

const failed = node => node.closest('[data-send-status="failed"],[data-status="error"],[data-status="failed"]');
// Rich editors can insert zero-width placeholders and normalize paragraphs.
const compact = value => value.replace(/[\s\u200b\u2060\ufeff]/g, '');
const previewWait = 1200;

// Look only inside chat messages. Do not treat a copy of the instructions in an
// answer, the draft, or a rendered widget as evidence of a previous send.
export function promptNodes(site) {
  const result = new Set();
  const generic = '[data-message-id],[data-msg-id],.message,.chat-message,.message-content,.bubble';
  for (const message of document.querySelectorAll(site.user + ',' + generic)) {
    if (message.closest('[data-iui],nav,aside,[contenteditable],pre,' + site.answer)) continue;
    if (!hasPrompt(message.textContent)) continue;
    if (message.querySelector('[contenteditable="true"],textarea,' + site.answer)) continue;
    let node = message;
    while (true) {
      const child = [...node.children].find(item => hasPrompt(item.textContent));
      if (!child) break;
      node = child;
    }
    result.add(node);
  }
  return result;
}

export function createSession(site, store, schedule, notify) {
  const storageKey = id => 'iui:sent:' + location.origin + ':' + id;
  const owners = new WeakMap();
  const rejectedBubbles = new WeakSet();
  let current = site.conversation();
  let sent = Boolean(current && store.get(storageKey(current)));
  let pending;
  let paste;
  let transferable = false;
  let anchor;
  const latestUser = () => [...document.querySelectorAll(site.user)].reverse().find(node =>
    !node.closest('[data-iui],nav,aside,form,' + site.answer) && !node.querySelector(site.answer));

  function mark() {
    paste = null;
    if (!sent && current) store.set(storageKey(current), true);
    sent = true;
  }

  function finish(undo) {
    if (!pending) return;
    const { editor, timer, receipt, prefix, suffix, deadline } = pending;
    clearTimeout(timer);
    clearTimeout(receipt);
    pending = null;
    // While waiting for the preview we haven't written any text to undo.
    if (!undo || deadline || prefix == null || !editor.isConnected) return;
    const draft = readEditor(editor);
    // Only roll back a partial insert when it is still an exact prefix of
    // our suffix. Never delete text typed after the attempted send.
    if (draft.startsWith(prefix) && draft.slice(prefix.length).trim() && suffix.startsWith(draft.slice(prefix.length))) {
      editEnd(editor, '', prefix.length);
      return;
    }
    const start = draft.lastIndexOf(BEGIN);
    if (start < 0 || !draft.trimEnd().endsWith(END) || compact(draft.slice(start)) !== compact(PROMPT)) return;
    const before = draft.slice(0, start);
    // Preserve other edits and never clear a draft to cancel an attempted send.
    const from = before === prefix + '\n\n' ? prefix.length : start;
    editEnd(editor, '', from);
  }

  function reset(id) {
    finish(true);
    paste = null;
    current = id;
    sent = Boolean(id && store.get(storageKey(id)));
    transferable = false;
    anchor = null;
  }

  function observe(markers, settle = false) {
    const id = site.conversation();
    if (id !== current) {
      // The first send commonly moves /new to /chat/<id> after the draft clears.
      // Never carry the flag directly from one named conversation to another.
      if (!current && id && (pending || transferable)) {
        current = id;
        transferable = false;
        if (sent) store.set(storageKey(id), true);
        else sent = Boolean(store.get(storageKey(id)));
      } else reset(id);
    }
    if (!id && anchor && !anchor.isConnected && !markers.size && !pending) reset('');
    let rejected = false;
    let accepted = false;
    for (const node of markers) {
      // A SPA may retain the previous thread in the DOM while the next loads.
      const owner = owners.get(node);
      if (owner != null && owner !== current && !(owner === '' && (pending || sent))) continue;
      owners.set(node, current);
      if (failed(node)) {
        // A previous failed bubble may still be visible while retrying.
        if (rejectedBubbles.has(node)) continue;
        rejectedBubbles.add(node);
        rejected = true;
        continue;
      }
      rejectedBubbles.delete(node);
      accepted = true;
      anchor = node;
      if (!current && pending) transferable = true;
      mark();
      finish(false);
    }
    if (rejected && !accepted) {
      if (sent && current) store.set(storageKey(current), false);
      sent = transferable = false;
      finish(true);
      notify('消息发送失败，下次发送将重试附加提示词');
      return;
    }
    if (!pending?.ready) return;
    const editor = pending.editor.isConnected ? pending.editor : site.composer();
    if (editor && !pending.receipt && !compact(readEditor(editor))) {
      // Give the page time to commit its user bubble before falling back to
      // a cleared editor on sites which don't expose the transcript.
      pending.receipt = setTimeout(() => observe(promptNodes(site), true), 350);
    }
    if (settle && pending.receipt) {
      const last = latestUser();
      // A file conversion may discard even the original text. Neither a
      // new file bubble nor a truncated opening marker confirms delivery.
      if (last && last !== pending.previous && (failed(last) || !hasPrompt(last.textContent))) {
        finish(false);
        notify('未检测到完整提示词，下次发送将重试');
        return;
      }
      // A file-only send also clears the editor when the site's handler
      // picked up the file without our text. Require the actual prompt bubble.
      if (pending.attachment || last || pending.before) return;
      if (!current) transferable = true;
      mark();
      finish(false);
    }
  }

  function pasted(editor) {
    if (pending?.deadline) finish(false);
    if (!sent && !pending) paste = { editor, before: site.beforePaste(editor), at: Date.now(), id: site.conversation() };
  }

  function recentPaste(editor) {
    return paste?.editor === editor && paste.id === current && Date.now() - paste.at < previewWait;
  }

  function append(editor, draft, suffix) {
    if (editEnd(editor, suffix)) return true;
    notify(editor.maxLength >= 0 && draft.length + suffix.length > editor.maxLength
      ? '未附加提示词，超出输入长度限制' : '未能写入提示词，下次发送将重试');
    return false;
  }

  // A deliberate menu action may override a stale receipt. It never submits
  // the page, marks a conversation, or starts a draft rollback timer.
  function manual(editor) {
    if (!editor) { notify('未找到对话输入框'); return; }
    const draft = readEditor(editor);
    if (hasPrompt(draft)) { notify('当前消息已有提示词'); return; }
    if (pending) { notify('正在确认上次发送'); return; }
    editor.focus({ preventScroll: true });
    if (!append(editor, draft, (compact(draft) ? '\n\n' : '') + PROMPT)) return;
    notify(hasPrompt(readEditor(editor)) ? '提示词已填入，尚未发送' : '未能写入完整提示词');
  }

  function inject(editor, defer) {
    observe(promptNodes(site), true);
    const draft = readEditor(editor);
    if (current && !sent) sent = Boolean(store.get(storageKey(current)));
    if (sent || pending) return;
    const attachment = !compact(draft);
    const before = paste?.editor === editor && paste.id === current && Date.now() - paste.at < 120000 ? paste.before : null;
    const missing = attachment && !site.hasAttachment(editor, before);
    if (missing && !(defer && before && recentPaste(editor))) {
      if (before) notify('未识别到附件，可从油猴菜单手动附加提示词');
      return;
    }
    const existing = hasPrompt(draft);
    const suffix = (attachment ? '' : '\n\n') + PROMPT;
    pending = { editor, prefix: existing ? null : draft, suffix, attachment, before, previous: latestUser(),
      ready: existing || !defer, deadline: missing ? Date.now() + previewWait : 0 };
    if (missing) return pending;
    return stage(pending);
  }

  function stage(item) {
    const { editor, prefix: draft, suffix } = item;
    const existing = draft == null;
    if (!existing && !append(editor, draft, suffix)) {
      finish(false);
      return;
    }
    if (pending !== item) return;
    if (!existing && item.ready && readEditor(editor) !== draft + suffix) {
      finish(true);
      notify('未能写入完整提示词，下次发送将重试');
      return;
    }
    schedule();
    // If the page rejected the send or Enter meant newline, put the draft back.
    pending.timer = setTimeout(() => {
      observe(promptNodes(site), true);
      if (pending && !existing) notify(pending.receipt
        ? (pending.attachment ? '未确认附件消息包含提示词，下次发送将重试' : '未检测到完整提示词，下次发送将重试')
        : '未确认发送，请检查输入框后重试');
      finish(true);
    }, 1300);
    return !existing && pending;
  }

  function confirm(item, valid) {
    if (item !== pending) return false;
    const { editor, prefix, suffix, attachment } = item;
    // Hold only the original user action. Do not write anything until the
    // empty draft has a real preview; then allow one controlled-input commit.
    if (item.deadline) {
      if (!valid || site.conversation() !== current || readEditor(editor) !== prefix) {
        finish(false);
        return false;
      }
      if (Date.now() >= item.deadline) {
        finish(false);
        notify('未识别到附件，未发送，请检查后重试');
        return false;
      }
      if (!site.hasAttachment(editor, item.before)) return 'wait';
      item.deadline = 0;
      return stage(item) ? 'wait' : false;
    }
    if (!valid || compact(readEditor(editor)) !== compact(prefix + suffix)
        || site.conversation() !== current || (attachment && !site.hasAttachment(editor, item.before))) {
      finish(true);
      notify('输入内容已变化，请检查后重新发送');
      return false;
    }
    item.ready = true;
    return true;
  }

  function navigate(newChat = false) {
    transferable = false;
    if (newChat || pending) reset(site.conversation());
  }
  return { observe, inject, confirm, pasted, manual, recentPaste, waiting: editor => pending?.editor === editor && !pending.ready,
    navigate, destroy: () => finish(true) };
}
