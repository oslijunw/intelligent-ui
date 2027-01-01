import { BEGIN, END, PROMPT, hasPrompt } from './prompt.js';
import { editEnd, readEditor } from './adapters.js';

const failed = node => node.closest('[data-send-status="failed"],[data-status="error"],[data-status="failed"]');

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

export function createSession(site, store, schedule) {
  const storageKey = id => 'iui:sent:' + location.origin + ':' + id;
  const owners = new WeakMap();
  const rejectedBubbles = new WeakSet();
  let current = site.conversation();
  let sent = Boolean(current && store.get(storageKey(current)));
  let pending;
  let transferable = false;
  let anchor;

  function mark() {
    if (!sent && current) store.set(storageKey(current), true);
    sent = true;
  }

  function finish(undo) {
    if (!pending) return;
    const { editor, timer, prefix } = pending;
    clearTimeout(timer);
    pending = null;
    if (!undo || prefix == null || !editor.isConnected) return;
    const draft = readEditor(editor);
    const start = draft.lastIndexOf(BEGIN);
    if (start < 0 || !draft.trimEnd().endsWith(END)) return;
    const before = draft.slice(0, start);
    // Preserve other edits and never clear a draft to cancel an attempted send.
    const from = before === prefix + '\n\n' ? prefix.length : start;
    editEnd(editor, '', from);
  }

  function reset(id) {
    finish(true);
    current = id;
    sent = Boolean(id && store.get(storageKey(id)));
    transferable = false;
    anchor = null;
  }

  function observe(markers) {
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
      return;
    }
    if (!pending) return;
    const editor = pending.editor.isConnected ? pending.editor : site.composer();
    if (editor && !readEditor(editor).trim()) {
      // Some sites do not expose the user bubble. An emptied composer after a
      // send is a second signal. A click alone never commits the flag.
      if (!current) transferable = true;
      mark();
      finish(false);
    }
  }

  function inject(editor) {
    observe(promptNodes(site));
    const draft = readEditor(editor);
    if (current && !sent) sent = Boolean(store.get(storageKey(current)));
    if (sent || !draft.trim() || pending) return;
    const existing = hasPrompt(draft);
    pending = { editor, prefix: existing ? null : draft };
    if (!existing && !editEnd(editor, '\n\n' + PROMPT)) { finish(false); return; }
    schedule();
    // If the page rejected the send or Enter meant newline, put the draft back.
    if (pending) pending.timer = setTimeout(() => {
      observe(promptNodes(site));
      finish(true);
    }, 1300);
    return !existing && Boolean(pending);
  }

  function navigate(newChat = false) {
    transferable = false;
    if (newChat || pending) reset(site.conversation());
  }
  return { observe, inject, navigate, destroy: () => finish(true) };
}
