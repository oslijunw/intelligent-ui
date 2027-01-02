import { adapter, editEnd, readEditor } from './adapters.js';
import { createSession, promptNodes } from './session.js';
import { renderer, createSwitch, notify } from './renderer.js';

export function start(loadSDK) {
  if (window.top !== window || !/^https?:$/.test(location.protocol)) return;
  const site = adapter();
  const key = 'iui:enabled:' + location.origin;
  const fallback = new Map();
  const store = {
    get(name, defaultValue = false) {
      try { return GM_getValue(name, defaultValue); }
      catch { return fallback.get(name) ?? defaultValue; }
    },
    set(name, value) {
      fallback.set(name, value);
      try { GM_setValue(name, value); } catch { /* Tab-only if storage is unavailable. */ }
    },
  };
  let enabled = store.get(key, site.known);
  let menu, manualMenu, session, views, control, sdk, timer, replaying;

  function schedule() {
    if (timer == null) timer = setTimeout(sync, 75);
  }
  function sync() {
    timer = null;
    if (!document.body || (!enabled && !site.known)) return;
    const editor = site.composer();
    control ??= createSwitch(toggle);
    control.update(editor, enabled);
    if (!enabled) return;
    const markers = promptNodes(site);
    session.observe(markers);
    views.sync(markers);
  }

  function continueChat(action) {
    const editor = site.composer();
    if (!enabled || action.signal.aborted || !editor) return false;
    const text = String(action.params?.text || '').trim();
    if (!text) return false;
    const state = Object.keys(action.state || {}).length ? '\n当前选择：' + JSON.stringify(action.state) : '';
    const draft = readEditor(editor);
    editor.focus();
    // Never invoke a site's send handler on behalf of model-generated content.
    return editEnd(editor, (draft.trim() ? '\n\n' : '') + text + state);
  }

  function intercept(event) {
    if (!enabled || replaying || event.defaultPrevented || !(event.target instanceof Element)
        || event.target.closest('[data-iui]')) return;
    if (event.type === 'keydown' && (event.key !== 'Enter' || event.shiftKey || event.altKey
        || event.isComposing || event.keyCode === 229 || event.repeat)) return;
    if (event.type === 'click') {
      const nav = event.target.closest('a[href],button,[role="button"]');
      const name = (nav?.getAttribute('aria-label') || nav?.title || nav?.textContent || '').trim();
      if (nav && (/^(?:新建对话|新对话|开启新对话|新建聊天|新聊天|new chat|new conversation)(?:$|\s)/i.test(name)
          || /new-chat|new-conversation/.test(nav.dataset.testid || ''))) {
        session.navigate(true);
        return;
      }
      if (nav?.matches('a[href]')) { session.navigate(); return; }
    }
    const editor = site.composer(event.target);
    if (!editor) return;
    if (event.type === 'paste') {
      // Capture only the existing file markers, not clipboard data or contents.
      if (editor.contains(event.target)) session.pasted(editor);
      return;
    }
    if (event.type === 'keydown' && !editor.contains(event.target)) return;
    if (event.type === 'submit' && event.target !== editor.closest('form')) return;
    if (event.type === 'click' && !site.isSend(event.target, editor)) return;
    // A click, Enter and a form submit can all describe one user action.
    if (session.waiting(editor)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const defer = event.cancelable && (site.deferInput(editor)
      || (session.recentPaste(editor) && !readEditor(editor).trim()));
    const target = event.target;
    const button = event.type === 'click' && target.closest('button,[role="button"],input[type="submit"]');
    const submitter = event.submitter;
    const url = location.href;
    const active = session;
    const inserted = active.inject(editor, defer);
    // Controlled editors can commit their state after the input event. Hold
    // only the first action, and verify the draft again before delivering it.
    if (!inserted || !defer) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const replay = event.type === 'keydown' ? new KeyboardEvent('keydown', event)
      : event.type === 'click' ? new MouseEvent('click', event) : null;
    const resume = () => {
      if (session !== active) return;
      const dest = target.isConnected ? target : button;
      const valid = location.href === url && dest?.isConnected && site.composer(dest) === editor
        && (event.type !== 'click' || site.isSend(dest, editor))
        && (event.type !== 'submit' || (dest === editor.closest('form') && (!submitter || submitter.form === dest)));
      const status = active.confirm(inserted, valid);
      if (status === 'wait') {
        setTimeout(resume, 24);
        return;
      }
      if (!status) return;
      replaying = true;
      try {
        if (replay) dest.dispatchEvent(replay);
        else dest.requestSubmit(submitter || undefined);
      } finally { replaying = false; }
    };
    setTimeout(resume, 24);
  }

  const observer = new MutationObserver(schedule);
  // Hash routers can assign the conversation ID via a hashchange after sending.
  // Let the session reconcile that transition before resetting any receipt.
  const navigation = schedule;
  function toggle() {
    enabled = !enabled;
    store.set(key, enabled);
    configure();
  }
  function configure() {
    observer.disconnect();
    clearTimeout(timer);
    timer = null;
    session?.destroy();
    views?.destroy();
    session = views = null;
    if (menu != null) GM_unregisterMenuCommand(menu);
    if (manualMenu != null) GM_unregisterMenuCommand(manualMenu);
    menu = GM_registerMenuCommand((enabled ? '在本站停用' : '在本站启用') + ' Intelligent UI', toggle);
    manualMenu = enabled ? GM_registerMenuCommand('为当前消息附加提示词', () => session?.manual(site.composer(document.activeElement))) : null;
    for (const type of ['keydown', 'click', 'submit', 'paste']) {
      window.removeEventListener(type, intercept, true);
      if (enabled) window.addEventListener(type, intercept, true);
    }
    for (const type of ['popstate', 'hashchange']) {
      window.removeEventListener(type, navigation);
      if (enabled) window.addEventListener(type, navigation);
    }
    window.removeEventListener('resize', schedule);
    if (!enabled && !site.known) {
      control?.destroy();
      control = null;
      return;
    }
    if (enabled) {
      session = createSession(site, store, schedule, notify);
      views = renderer(site, () => sdk ??= loadSDK(), continueChat);
    }
    window.addEventListener('resize', schedule);
    observer.observe(document, {
      childList: true, subtree: true, characterData: enabled, attributes: true,
      attributeFilter: ['data-language', 'data-lang', 'class',
        'data-is-streaming', 'data-streaming', 'data-message-status', 'aria-busy',
        'data-testid', 'aria-label', 'hidden', 'aria-hidden', 'data-code-block', 'data-message-author-role', 'data-role', 'data-duet-open', 'data-theme',
        'contenteditable', 'data-chat-id', 'data-thread-id', 'data-conversation-id', 'data-status', 'data-send-status'],
    });
    schedule();
  }
  configure();
}
