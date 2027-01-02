const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { createWorkerHarness } = require('./worker-harness.cjs');

const script = new vm.Script(readFileSync(path.join(__dirname, '../userscript/intelligent-ui.user.js'), 'utf8'),
  { filename: 'intelligent-ui.user.js' });
const begin = '【IntelligentUI · DIL/1】';
const end = '【/IntelligentUI】';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, timeout = 2200) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) assert.fail('Timed out waiting for ' + check);
    await wait(15);
  }
}
const basic = '<main></main><form><textarea id="chat-input"></textarea><button type="submit">发送</button></form>';
function page(t, url, html = basic, storage = new Map()) {
  const dom = new JSDOM('<!doctype html>' + html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window: w } = dom;
  const doc = w.document;
  const errors = [];
  const menu = new Map();
  w.addEventListener('error', e => errors.push(e.error));
  w.addEventListener('submit', e => e.preventDefault());
  Object.assign(w, {
    TextEncoder, TextDecoder, structuredClone,
    GM_getValue: (key, fallback) => storage.get(key) ?? fallback,
    GM_setValue: (key, value) => storage.set(key, value),
    GM_registerMenuCommand(name, handler) { menu.set(name, handler); return name; },
    GM_unregisterMenuCommand(name) { menu.delete(name); },
  });
  script.runInContext(dom.getInternalVMContext());
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  const editor = doc.querySelector('textarea,[contenteditable]');
  const get = () => editor.matches('textarea') ? editor.value : editor.textContent;
  const set = text => { if (editor.matches('textarea')) editor.value = text; else editor.textContent = text; };
  function enter(extra = {}) {
    editor.dispatchEvent(new w.KeyboardEvent('keydown', { bubbles: true, key: 'Enter', cancelable: true, ...extra }));
  }
  return { w, doc, editor, set, get, enter, storage, menu, toggle: () => [...menu.values()][0]() };
}

const sites = [
  ['chat.deepseek.com/a/chat/s/abc', '<textarea id="chat-input"></textarea>', '<div role="button" class="ds-icon-button--primary"></div>'],
  ['chatgpt.com/c/a', '<div id="prompt-textarea" contenteditable="true"></div>', '<button data-testid="send-button"></button>'],
  ['claude.ai/chat/b', '<div class="ProseMirror" contenteditable="true"></div>', '<button aria-label="Send message"></button>'],
  ['gemini.google.com/app/c', '<rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>', '<button class="send-button"></button>'],
  ['www.doubao.com/chat/d', '<textarea data-testid="chat_input_input"></textarea>', '<button id="flow-end-msg-send"></button>'],
  ['www.kimi.com/chat/e', '<div class="chat-input-editor" contenteditable="true"></div>', '<div class="send-button-container"></div>'],
  ['chat.qwen.ai/c/f', '<textarea id="chat-input"></textarea>', '<button class="chat-prompt-send-button"></button>'],
  ['yuanbao.tencent.com/chat/agent/g', '<div class="ql-editor" contenteditable="true"></div>', '<button class="agent-dialogue__input__send"></button>'],
  ['chatglm.cn/main/alltoolsdetail?cid=h', '<textarea id="chat-prompt"></textarea>', '<button id="send-message-button"></button>'],
  ['grok.com/c/i', '<div class="tiptap" contenteditable="true"></div>', '<button aria-label="Submit"></button>'],
  ['www.perplexity.ai/search/j', '<div contenteditable="true" id="ask-input"></div>', '<button data-testid="submit-button"></button>'],
];
test('the first message carries the complete repository prompt followed only by the web fence rule', t => {
  const native = readFileSync(path.join(__dirname, '../prompts/intelligent-ui.md'), 'utf8').replace(/\r\n?/g, '\n').trim();
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/native');
  p.set('画一个流程图');
  p.enter();
  const sent = p.get();
  const prefix = '画一个流程图\n\n' + begin + '\n';
  assert.ok(sent.startsWith(prefix));
  assert.equal(sent.slice(prefix.length, prefix.length + native.length), native);
  const tail = sent.slice(prefix.length + native.length);
  assert.match(tail, /^\n\n[^\n]*```dil[^\n]*\/\/ @intelligent-ui[^\n]*\n【\/IntelligentUI】$/);
  assert.equal(sent.split(native).length, 2);
  assert.ok(!sent.includes('按当前人数继续分析'));
});

for (const [url, editor, button] of sites) {
  test('first click, Enter and restored thread at ' + url, async t => {
    const html = '<main>' + editor + '<section>' + button + '</section></main>';
    const p = page(t, 'https://' + url, html);
    const send = p.doc.querySelector('section').firstElementChild;
    let sent;
    send.addEventListener('click', () => { sent = p.get(); p.set(''); });
    p.set('费用怎么算');
    send.click();
    await until(() => sent !== undefined);
    assert.ok(sent.startsWith('费用怎么算\n\n' + begin));
    assert.ok(sent.endsWith(end));
    await until(() => p.storage.size);
    p.set('追问');
    p.enter();
    assert.equal(p.get(), '追问');
    const other = page(t, 'https://' + url, html, p.storage);
    other.set('刷新');
    other.enter();
    assert.equal(other.get(), '刷新');
    assert.ok([...p.storage.values()].every(value => value === true));
    assert.ok(!JSON.stringify([...p.storage]).includes('费用怎么算'));
  });
}

test('send events coalesce, a newly assigned ID inherits only its own receipt', async t => {
  const p = page(t, 'https://chat.deepseek.com/');
  p.set('第一问');
  p.enter();
  p.doc.querySelector('button').click();
  assert.equal(p.get().split(begin).length, 2);
  const bubble = p.doc.createElement('div');
  bubble.className = 'ds-message';
  bubble.textContent = p.get();
  p.doc.querySelector('main').append(bubble);
  p.set('');
  await until(() => p.doc.querySelector('[data-iui="prompt"]'));
  assert.equal(bubble.style.display, 'none');
  const folded = bubble.previousElementSibling.shadowRoot;
  assert.equal(folded.querySelector('.question').textContent, '第一问');
  folded.querySelector('button').click();
  assert.equal(bubble.style.display, '');
  p.w.history.replaceState({}, '', '/a/chat/s/first');
  p.set('第二问');
  p.enter();
  assert.equal(p.get(), '第二问');
  p.w.history.pushState({}, '', '/a/chat/s/other');
  p.set('不同会话');
  p.enter();
  assert.ok(p.get().includes(begin));
  bubble.remove();
  p.w.history.back();
  await until(() => p.w.location.pathname.endsWith('first'));
  p.set('回到开始');
  p.enter();
  assert.equal(p.get(), '回到开始');
  p.w.history.pushState({}, '', '/');
  p.set('重新开始');
  p.enter();
  assert.ok(p.get().includes(begin));
});

test('other hosts need opt-in, support form submission and leave search inputs alone', async t => {
  const p = page(t, 'https://bot.example/chat/123', basic + '<form role="search"><textarea id="search"></textarea><button>提交</button></form>');
  p.set('私有对话');
  p.enter();
  await wait(100);
  assert.equal(p.get(), '私有对话');
  assert.equal(p.doc.querySelector('[data-iui]'), null);
  p.toggle();
  p.doc.querySelector('[role=search] button').click();
  assert.equal(p.get(), '私有对话');
  p.doc.querySelector('form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
  assert.ok(p.get().endsWith(end));
  p.toggle();
  assert.equal(p.get(), '私有对话');
  assert.equal(p.doc.querySelector('[data-iui]'), null);
});

test('ignore IME, line breaks and non-send buttons, restore a rejected draft before retry', async t => {
  const p = page(t, 'https://chatgpt.com/c/t', basic + '<button id="other" type="button">上传</button>');
  p.set('中文');
  p.enter({ shiftKey: true });
  p.enter({ isComposing: true });
  p.doc.querySelector('#other').click();
  assert.equal(p.get(), '中文');
  p.enter();
  assert.ok(p.get().includes(begin));
  await until(() => p.get() === '中文');
  assert.equal(p.storage.size, 0);
  p.enter();
  assert.equal(p.get().split(begin).length, 2);
});

test('history marker prevents reinjection but an assistant quoting the prompt does not', t => {
  for (const role of ['user', 'assistant']) {
    const html = basic + '<div data-message-author-role="' + role + '">old' + begin + 'about DIL' + end + '</div>';
    const p = page(t, 'https://chatgpt.com/c/test', html);
    p.set('继续');
    p.enter();
    assert.equal(p.get().includes(begin), role !== 'user');
  }
});

function addCode(p, source, language = 'dil', role = 'assistant') {
  const outer = p.doc.createElement('article');
  outer.dataset.messageAuthorRole = role;
  const pre = p.doc.createElement('pre');
  const code = p.doc.createElement('code');
  if (language) code.className = 'language-' + language;
  code.textContent = source;
  pre.append(code);
  outer.append(pre);
  p.doc.querySelector('main').append(outer);
  return { outer, pre, code };
}
const panel = p => p.doc.querySelector('[data-iui="render"]')?.shadowRoot;
const sdk = p => panel(p)?.querySelector('[data-intelligent-ui]')?.shadowRoot;
const root = p => sdk(p)?.querySelector('.dil-root');

test('only DIL in replies is upgraded and the SDK retains its own color scheme and palette', async t => {
  const p = page(t, 'https://chatgpt.com/c/ui');
  const js = addCode(p, '<card>example</card>', 'js');
  const user = addCode(p, '<card>user</card>', 'dil', 'user');
  const ui = addCode(p, '<card><title>小计</title></card>');
  await until(() => root(p)?.textContent.includes('小计'));
  assert.equal(p.doc.querySelectorAll('[data-iui="render"]').length, 1);
  assert.equal(js.pre.style.display, '');
  assert.equal(user.pre.style.display, '');
  assert.equal(ui.pre.style.display, 'none');
  const original = root(p);
  const assertNativeTheme = () => {
    assert.doesNotMatch(root(p).style.cssText, /--dil-|color-scheme/);
    assert.match(sdk(p).querySelector('style').textContent, /prefers-color-scheme:\s*dark/);
    for (const host of p.doc.querySelectorAll('[data-iui]')) {
      assert.doesNotMatch(host.shadowRoot.querySelector('style').textContent, /--dil-|#[0-9a-f]{3,8}\b/i);
    }
  };
  assertNativeTheme();
  panel(p).querySelector('button').click();
  assert.equal(ui.pre.style.display, '');
  panel(p).querySelector('button').click();
  p.doc.documentElement.dataset.theme = 'dark';
  ui.code.textContent += '<text>明细</text>';
  await until(() => root(p)?.textContent.includes('明细'));
  assert.equal(root(p), original);
  assertNativeTheme();
  p.toggle();
  assert.equal(ui.pre.style.display, '');
  assert.equal(root(p), undefined);
  p.toggle();
  await until(() => root(p)?.textContent.includes('小计'));
  ui.outer.remove();
  await until(() => !original.isConnected && !panel(p));
});

// jsdom does not run srcdoc frames. Bridge just the postMessage boundary to the
// project's actual DIL Worker harness. The compiler and DOM renderer run from
// the installable script, with no replacement SDK or model-generated HTML.
function connectWorker(p) {
  const frame = sdk(p).querySelector('iframe[data-dil-sandbox]');
  assert.equal(frame.getAttribute('sandbox'), 'allow-scripts');
  const send = data => {
    const e = new p.w.Event('message');
    Object.assign(e, { source: frame.contentWindow, data: { ...data, __dilFrame: true, protocolVersion: 1 } });
    p.w.dispatchEvent(e);
  };
  // postMessage delivers on a different event loop. DOM painting should not
  // run inside the VM's execution budget for a model-generated callback.
  const worker = createWorkerHarness(data => queueMicrotask(() => {
    if (frame.isConnected) send(data);
  }));
  const transport = {
    postMessage(message) {
      if (message.kind === 'createRunner') worker.createRunner(message.runnerId, message);
      if (message.kind === 'setCompiledDil') worker.setCompiledDil(message);
      if (message.kind === 'trigger') worker.trigger(message.fnId, message.args);
    },
  };
  Object.defineProperty(frame, 'contentWindow', { value: transport });
  send({ kind: 'ready' });
}

test('a signed reply preserves state while streaming and fills a follow-up without sending it', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/cost');
  p.set('做一个计算器');
  p.enter();
  // A simulated answer belongs in this fixture, never in the injected prompt.
  const example = `// @intelligent-ui
{@body const [count,setCount] = DIL.useState(3)}
<card>
  <slider label="人数" min={1} max={50} value={count} onChange={setCount}/>
  <title>合计 ¥{count * 29}</title>
  <button onClick={()=>GenUI.issueNewTurn("按当前人数继续分析")}>继续分析</button>
</card>`;
  p.set('');
  const block = addCode(p, example, '');
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p).textContent.includes('87'));
  const slider = root(p).querySelector('input[type="range"]');
  slider.value = '7';
  slider.dispatchEvent(new p.w.Event('input', { bubbles: true }));
  await until(() => root(p).textContent.includes('203'));
  block.code.textContent += '\n<text>已生成</text>';
  await until(() => root(p).textContent.includes('已生成') && root(p).getAttribute('aria-busy') === 'false');
  assert.equal(root(p).querySelector('input'), slider);
  assert.equal(slider.value, '7');
  let submissions = 0;
  p.doc.querySelector('form').addEventListener('submit', () => submissions++);
  p.set('保留草稿');
  root(p).querySelector('button').click();
  await until(() => p.get().includes('"count":7'));
  assert.equal(p.get(), '保留草稿\n\n按当前人数继续分析\n当前选择：{"count":7}');
  assert.equal(submissions, 0);
  p.enter();
  assert.ok(!p.get().includes(begin));
});

test('a blocked sandbox leaves source access manual and never runs raw AppBlock HTML', async t => {
  const p = page(t, 'https://claude.ai/chat/fallback');
  const block = addCode(p, '{@body const [n,setN] = DIL.useState(1)}<text>{n}</text>');
  await until(() => sdk(p)?.querySelector('iframe'));
  const frame = sdk(p).querySelector('iframe');
  const event = new p.w.Event('message');
  Object.assign(event, { source: frame.contentWindow, data: { __dilFrame: true, kind: 'failure', stage: 'worker_create' } });
  p.w.dispatchEvent(event);
  assert.equal(block.pre.style.display, 'none');
  assert.equal(panel(p).querySelector('.error').textContent, '交互环境启动失败');
  panel(p).querySelector('button').click();
  assert.equal(block.pre.style.display, '');
  assert.ok(block.code.textContent.includes('DIL.useState'));
  block.outer.remove();
  addCode(p, '<AppBlock title="test" app_block_id="block"><script>window.bad=true</script></AppBlock>');
  await until(() => sdk(p)?.querySelector('iframe') !== frame && sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p)?.getAttribute('aria-busy') === 'false');
  assert.equal(sdk(p).querySelectorAll('iframe:not([data-dil-sandbox])').length, 0);
  assert.equal(p.w.bad, undefined);
});

test('DeepSeek unlabelled send icon next to upload, and a code-block header without a language class', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/icon', `
    <main>
      <div class="ds-message"><div class="ds-markdown">
        <div class="md-code-block">
          <div class="md-code-block-banner"><span class="md-code-block-language">dil</span><button>复制</button></div>
          <pre><code>&lt;card&gt;&lt;title&gt;测试卡片&lt;/title&gt;&lt;/card&gt;</code></pre>
        </div>
      </div></div>
      <div><textarea id="chat-input"></textarea><div>
        <div role="button" class="ds-icon-button"><span id="upload"></span></div>
        <div role="button" class="ds-icon-button"><span id="send"></span></div>
      </div></div>
    </main>`);
  const ordinary = addCode(p, '// @intelligent-ui\n<card>sample</card>', 'javascript');
  p.set('问题');
  p.doc.querySelector('#upload').click();
  assert.equal(p.get(), '问题');
  p.doc.querySelector('#send').click();
  assert.ok(p.get().endsWith(end));
  await until(() => root(p)?.textContent.includes('测试卡片'));
  assert.equal(ordinary.pre.style.display, '');
  assert.equal(p.doc.querySelector('.md-code-block').style.display, 'none');
});

test('DeepSeek streams before the markdown wrapper arrives and preserves the live view across pre replacements', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/rerender', `
    <main><div class="ds-message" data-streaming="true">
      <div class="ds-assistant-message-main-content"><pre><code></code></pre></div>
    </div></main>`);
  const reply = p.doc.querySelector('.ds-assistant-message-main-content');
  const original = reply.querySelector('pre');
  const prefix = `// @intelligent-ui
<column gap={3}>
  <title size="lg">火星基地能源调度 · 精简版</title>
  {@body const [solarCap,setSolarCap] = DIL.useState(300)}
  <slider min={100} max={1000} value={solarCap} onChange={setSolarCap}/>
  <text>{solarCap} kW</text>`;
  original.firstChild.textContent = prefix;
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p)?.textContent.includes('300 kW'));
  const view = root(p);
  const slider = view.querySelector('input');
  slider.value = '600';
  slider.dispatchEvent(new p.w.Event('input', {bubbles: true}));
  await until(() => view.textContent.includes('600 kW'));
  assert.equal(view.getAttribute('aria-busy'), 'true');
  reply.classList.add('ds-markdown');
  const next = p.doc.createElement('div');
  next.className = 'md-code-block-code';
  next.textContent = prefix + '\n<text>新增结果</text>\n</column>';
  original.replaceWith(next);
  await until(() => root(p)?.textContent.includes('新增结果'));
  assert.equal(root(p), view);
  assert.equal(root(p).querySelector('input'), slider);
  assert.equal(slider.value, '600');
  assert.equal(original.style.display, '');
  assert.equal(next.style.display, 'none');
  reply.classList.remove('ds-markdown');
  reply.parentElement.dataset.streaming = 'false';
  await until(() => view.getAttribute('aria-busy') === 'false');
  assert.equal(p.doc.querySelectorAll('[data-iui="render"]').length, 1);
  assert.match(view.textContent, /600 kW/);
  panel(p).querySelector('button').click();
  assert.equal(next.style.display, '');
});

test('DeepSeek accepts decorated DIL lines, skips user messages, thinking and unrelated code', async t => {
  const signed = '// @intelligent-ui\n&lt;title&gt;跳过&lt;/title&gt;';
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/roles', `
    <main>
      <div class="ds-message"><pre data-lang="dil">${signed}</pre></div>
      <div class="ds-user-message"><div class="ds-markdown"><pre>${signed}</pre></div></div>
      <div data-testid="ds-message" data-message-author-role="assistant">
        <div class="ds-think-content"><pre>${signed}</pre></div>
        <div class="md-code-block"><span class="md-code-block-language">html</span><pre>${signed}</pre></div>
        <pre><code class="language-javascript">${signed}</code></pre>
        <pre>// @intelligent-ui-example\n&lt;title&gt;错误标记&lt;/title&gt;</pre>
        <pre><code>&lt;!DOCTYPE html&gt;&lt;html&gt;网页&lt;/html&gt;</code></pre>
        <div class="md-code-block-code"><span class="line"><span class="line-number">1</span>\u200b// @intelligent-ui</span><span class="line"><span class="line-number">2</span>&lt;title&gt;可见标题&lt;/title&gt;</span></div>
        <div data-lang="DIL">&lt;title&gt;语言标记&lt;/title&gt;</div>
      </div>
    </main>`);
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p)?.textContent.includes('可见标题'));
  assert.equal(p.doc.querySelectorAll('[data-iui="render"]').length, 2);
  assert.equal(p.doc.querySelector('[data-lang="DIL"]').style.display, 'none');
  assert.equal(p.doc.querySelectorAll('pre[style]').length, 0);
  assert.doesNotMatch(root(p).textContent, /跳过|错误标记|@intelligent-ui/);
});

test('one view per nested DIL block, including native DeepSeek code toolbars without a role', async t => {
  const block = `<div class="md-code-block">
    <div class="md-code-block-banner"><span class="md-code-block-language">dil</span><button>复制</button></div>
    <pre><code>// @intelligent-ui\n&lt;card&gt;基地&lt;/card&gt;</code></pre></div>`;
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/blocks', `
    <main>
      <div class="ds-message">${block}</div>
      <div class="ds-message" data-role="user">${block}</div>
      <div class="ds-message"><div class="ds-markdown">回复</div><div data-language="dil">
        <pre><code>// @intelligent-ui\n&lt;card&gt;第二段&lt;/card&gt;</code></pre></div></div>
    </main>`);
  await until(() => root(p)?.textContent.includes('基地'));
  assert.equal(p.doc.querySelectorAll('[data-iui="render"]').length, 2);
  assert.equal(p.doc.querySelector('[data-role="user"] [data-iui]'), null);
  assert.equal(p.doc.querySelector('[data-language="dil"] [data-iui]'), null);
  panel(p).querySelector('button').click();
  assert.equal(p.doc.querySelector('.md-code-block').style.display, '');
});

test('generic chat: no editor class, hash ID assigned after send, another tab and a new conversation', async t => {
  const html = '<main></main><div><textarea></textarea><button>发送</button></div>';
  const origin = 'https://intranet.example';
  const p = page(t, origin + '/#/chat/new', html);
  p.toggle();
  const parallel = page(t, origin + '/#/chat/123', html, p.storage);
  p.set('简单问题');
  p.doc.querySelector('button').click();
  assert.ok(p.get().endsWith(end));
  p.set('');
  p.w.location.hash = '/chat/123';
  await until(() => p.storage.size === 2);
  parallel.set('另一个标签页');
  parallel.enter();
  assert.equal(parallel.get(), '另一个标签页');
  p.w.location.hash = '/chat/456';
  p.set('另一段对话');
  p.enter();
  assert.ok(p.get().endsWith(end));
  p.w.location.hash = '/chat/new';
  p.set('新对话');
  p.enter();
  assert.ok(p.get().endsWith(end));
});

test('a failed message must not suppress the next successful injection', async t => {
  const p = page(t, 'https://chatgpt.com/c/failed');
  p.set('请重试');
  p.enter();
  const bubble = p.doc.createElement('div');
  bubble.dataset.messageAuthorRole = 'user';
  bubble.textContent = p.get();
  p.set('');
  p.doc.querySelector('main').append(bubble);
  await until(() => [...p.storage.values()].includes(true));
  bubble.dataset.sendStatus = 'failed';
  await until(() => [...p.storage.values()].includes(false));
  p.set('再试一次');
  p.enter();
  assert.ok(p.get().endsWith(end));
  bubble.dataset.sendStatus = 'sent';
  bubble.textContent = p.get();
  p.set('');
  await until(() => [...p.storage.values()].includes(true));
  p.set('已成功');
  p.enter();
  assert.equal(p.get(), '已成功');
});

test('rich text cancellation preserves formatted draft, input limit never truncates the prompt', t => {
  const p = page(t, 'https://claude.ai/chat/draft', '<div class="ProseMirror" contenteditable="true"><p><b>保留</b></p></div>');
  p.enter();
  assert.ok(p.get().endsWith(end));
  p.toggle();
  assert.equal(p.get(), '保留');
  assert.equal(p.editor.querySelector('b').textContent, '保留');
  const short = page(t, 'https://chat.deepseek.com/', '<textarea id="chat-input" maxlength="50"></textarea>');
  short.set('问题');
  short.enter();
  assert.equal(short.get(), '问题');
  assert.match(short.doc.querySelector('[data-iui="notice"]').shadowRoot.textContent, /输入长度限制/);
  assert.equal(short.storage.size, 0);
  short.editor.removeAttribute('maxlength');
  short.enter();
  assert.ok(short.get().endsWith(end));
});

test('the site switch stays mounted with no editor, on narrow screens and when disabled, and avoids Duet', async t => {
  const p = page(t, 'https://chat.deepseek.com/', '<main></main><div id="duet-userscript-launcher"></div>');
  const control = () => p.doc.querySelector('[data-iui="switch"]');
  await until(control);
  const host = control(), button = host.shadowRoot.querySelector('button');
  const duet = p.doc.getElementById('duet-userscript-launcher');
  assert.equal(button.getAttribute('aria-checked'), 'true');
  assert.equal(host.style.bottom, '56px');
  p.w.innerWidth = 390; p.w.innerHeight = 760;
  const form = p.doc.createElement('form');
  form.innerHTML = '<textarea id="chat-input"></textarea>';
  form.getBoundingClientRect = () => ({left: 12, top: 620, right: 378, bottom: 746, height: 126});
  p.doc.body.append(form);
  await until(() => host.style.bottom === '192px');
  assert.equal(duet.style.getPropertyValue('--duet-dock-bottom'), '152px');
  assert.equal(host.style.display, 'block');
  button.click();
  await until(() => button.getAttribute('aria-checked') === 'false');
  assert.equal(control(), host);
  form.remove();
  await until(() => host.style.bottom === '56px');
  duet.remove();
  await until(() => host.style.bottom === '16px');
  assert.equal(control(), host);
  assert.equal(p.doc.querySelectorAll('[data-iui="switch"]').length, 1);
});

// DeepSeek shows "TXT 5.77KB" only in history. Its actual paste preview has
// a filename in a text node and a restore action, with no file attributes.
const dsPasteCard = `<div class="ds-animated-size-item"><div tabindex="0"><div>
  <div><div><div>模拟器.txt</div><div></div></div><div>粘贴原文至输入框</div></div>
</div></div></div>`;
const dsHome = `<main><div class="tray"></div><div><input type="file" hidden>
  <div><textarea class="ds-scroll-area" placeholder="给 DeepSeek 发送消息"></textarea></div>
  <div role="button" class="ds-button ds-button--primary"></div>
</div></main>`;
function pastePreview(p) {
  const event = new p.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {get() { throw Error('clipboard read'); }});
  p.editor.dispatchEvent(event);
  assert.equal(event.defaultPrevented, false);
}

for (const via of ['Enter', 'click', 'immediate Enter']) {
  test('DeepSeek native paste card sends once via ' + via, async t => {
    const p = page(t, 'https://chat.deepseek.com/', dsHome);
    const tray = p.doc.querySelector('.tray');
    const sent = [];
    const receive = () => {
      sent.push(p.get());
      const bubble = p.doc.createElement('div');
      bubble.className = 'ds-message';
      bubble.innerHTML = '<div>模拟器.txt TXT 5.77KB</div><div></div>';
      bubble.lastChild.textContent = p.get();
      p.doc.querySelector('main').before(bubble);
      p.set('');
      tray.replaceChildren();
      p.w.history.replaceState({}, '', '/a/chat/s/paste');
    };
    p.editor.addEventListener('keydown', receive);
    const send = p.doc.querySelector('[role=button]');
    send.addEventListener('click', receive);
    pastePreview(p);
    if (via === 'immediate Enter') {
      p.enter();
      p.enter();
      await wait(80);
      assert.deepEqual(sent, []);
      tray.innerHTML = dsPasteCard;
    } else {
      tray.innerHTML = dsPasteCard;
      if (via === 'click') send.click(); else p.enter();
    }
    await until(() => sent.length > 0);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].startsWith(begin) && sent[0].endsWith(end));
    await until(() => p.storage.size === 1);
    p.set('继续');
    p.enter();
    assert.deepEqual(sent.slice(1), ['继续']);
  });
}

test('a late paste card cannot submit a changed draft, a new chat or a cancelled action', async t => {
  for (const stage of ['edit', 'navigate', 'disable', 'repaste', 'removed']) {
    const p = page(t, 'https://chat.deepseek.com/', dsHome);
    const sent = [];
    p.editor.addEventListener('keydown', () => sent.push(p.get()));
    pastePreview(p);
    p.enter();
    if (stage === 'edit') p.set('新草稿');
    if (stage === 'navigate') p.w.history.pushState({}, '', '/a/chat/s/other');
    if (stage === 'disable') {
      p.set('【');
      p.toggle();
    }
    if (stage === 'repaste') pastePreview(p);
    const tray = p.doc.querySelector('.tray');
    tray.innerHTML = dsPasteCard;
    if (stage === 'removed') {
      await until(() => p.get().startsWith(begin));
      tray.replaceChildren();
    }
    await wait(110);
    assert.deepEqual(sent, [], stage);
    assert.equal(p.get(), stage === 'edit' ? '新草稿' : stage === 'disable' ? '【' : '', stage);
    assert.equal([...p.storage.keys()].some(key => key.startsWith('iui:sent:')), false, stage);
  }
});

test('an unconfirmed paste times out without sending a prompt or using hidden or unrelated filenames', async t => {
  const p = page(t, 'https://chat.deepseek.com/', dsHome);
  const tray = p.doc.querySelector('.tray');
  tray.innerHTML = '<div tabindex="0">旧链接.txt</div>';
  const sent = [];
  p.editor.addEventListener('keydown', () => sent.push(p.get()));
  pastePreview(p);
  tray.insertAdjacentHTML('beforeend', '<div hidden>' + dsPasteCard + '</div><div data-status="failed">' + dsPasteCard + '</div><span>支持格式 .txt</span>');
  p.enter();
  await until(() => p.doc.querySelector('[data-iui=notice]'));
  tray.innerHTML = dsPasteCard;
  await wait(90);
  assert.deepEqual(sent, []);
  assert.equal(p.get(), '');
  assert.equal(p.storage.size, 0);
});

test('Doubao deep send button belongs to the same input surface, not a nearby composer', async t => {
  const p = page(t, 'https://www.doubao.com/chat/', `<main></main>
    <div data-testid="chat_input"><div class="guidance-input-content">
      ${'<div>'.repeat(7)}<div data-testid="chat_input_input"><div><div contenteditable="true" class="tiptap ProseMirror"></div></div></div>${'</div>'.repeat(7)}
      <button data-testid="chat_input_send_button" id="flow-end-msg-send" aria-label="发送"><span></span></button>
    </div></div>
    <div data-testid="chat_input"><button id="other" aria-label="发送"></button></div>`);
  p.set('原文');
  p.doc.querySelector('#other').click();
  assert.equal(p.get(), '原文');
  const send = p.doc.querySelector('#flow-end-msg-send');
  const sent = [];
  send.onclick = () => sent.push(p.get());
  send.firstChild.click();
  await until(() => sent.length === 1);
  assert.ok(sent[0].startsWith('原文\n\n' + begin) && sent[0].endsWith(end));
});

for (const via of ['click','keydown']) {
  test('message edit uses the inline editor only via ' + via, async t => {
    for (const deep of [true, false]) {
      const edit = deep ? `<div data-virtual-list-item-key="1">
        <div class="ds-textarea">${dsPasteCard}<textarea class="ds-textarea__textarea"></textarea></div>
        <div role="button" class="ds-button ds-button--primary" id="confirm">发送</div></div>`
        : `<div data-testid="send_message"><div data-testid="chat_input_input"><div data-testid="editing_message_content_input" contenteditable="true"></div></div>
          <button data-testid="editing_message_content_confirm" id="confirm">发送</button></div>`;
      const p = page(t, deep ? 'https://chat.deepseek.com/a/chat/s/edit' : 'https://www.doubao.com/chat/edit',
        `<main>${edit}<textarea id="chat-input" data-testid="chat_input_input">底部草稿</textarea></main>`);
      const sent = [];
      if (!deep) p.set('修改原文');
      const send = p.doc.querySelector('#confirm');
      (via === 'click' ? send : p.editor).addEventListener(via, () => sent.push(p.get()));
      if (via === 'click') send.click(); else p.enter();
      await until(() => sent.length === 1);
      assert.equal(p.doc.querySelector('#chat-input').value, '底部草稿');
      assert.ok(sent[0].startsWith((deep ? '' : '修改原文\n\n') + begin) && sent[0].endsWith(end));
    }
  });
}

test('a file conversion or a truncated echo cannot mark the conversation as injected', async t => {
  for (const echo of ['模拟器.txt TXT 21.44KB', '问题' + begin + '不完整']) {
    const p = page(t, 'https://chat.deepseek.com/a/chat/s/echo');
    p.set('问题');
    p.editor.addEventListener('keydown', () => {
      p.doc.querySelector('main').innerHTML = '<div class="ds-message">' + echo + '</div>';
      p.set('');
    }, {once:true});
    p.enter();
    await until(() => p.doc.querySelector('[data-iui=notice]'));
    assert.equal(p.storage.size, 0);
    p.set('重试');
    p.enter();
    assert.ok(p.get().endsWith(end));
  }
});

test('paste and Enter with only a TXT card reaches async DeepSeek state once and the next message is unchanged', async t => {
  const card = '<span>请为我构建…</span><span>TXT</span> <span>5.77 KB</span>';
  for (const [layout, file] of [
    ['inside', '<div role="button">' + card + '</div>'],
    ['outside', '<div><svg aria-hidden="true"></svg>' + card + '</div>'],
    ['no-icon', '<button type="button">' + card + '</button>'],
    ['paste', '<div title="火星基地.txt">已添加</div>'],
  ]) {
    const input = '<textarea id="chat-input"></textarea>';
    const p = page(t, 'https://chat.deepseek.com/a/chat/s/' + layout,
      '<main></main><section>' + (layout === 'no-icon' ? input : '<form>' + input + '</form>') + '</section>');
    const paste = new p.w.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {get(){throw Error('clipboard read');}});
    p.editor.dispatchEvent(paste);
    assert.equal(paste.defaultPrevented, false);
    const tray = layout === 'outside' ? p.doc.querySelector('section') : p.editor.parentNode;
    tray.insertAdjacentHTML('afterbegin', file);
    assert.equal(p.get(), '');
    let committed = '';
    const sent = [];
    p.editor.addEventListener('input', () => {
      const draft = p.get();
      queueMicrotask(() => { committed = draft; });
    });
    p.editor.addEventListener('keydown', () => {
      sent.push(committed);
      const bubble = p.doc.createElement('div');
      bubble.className = 'ds-message';
      bubble.textContent = committed;
      p.doc.querySelector('main').append(bubble);
      p.set('');
    });
    p.enter();
    await until(() => p.storage.size);
    assert.equal(sent.length, 1, layout);
    assert.ok(sent[0].startsWith(begin) && sent[0].endsWith(end), layout);
    committed = '下一问';
    p.set(committed);
    p.enter();
    assert.deepEqual(sent.slice(1), ['下一问']);
  }
});

test('a paste alone cannot authorize attachment injection and clearing a file draft is not proof of delivery', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/cleared',
    '<form><span title="历史.txt">历史</span><textarea id="chat-input"></textarea></form>');
  p.editor.dispatchEvent(new p.w.Event('paste', { bubbles: true }));
  p.enter();
  assert.equal(p.get(), '');
  p.doc.querySelector('form').insertAdjacentHTML('afterbegin', '<div class="file-preview">当前.txt</div>');
  p.editor.addEventListener('keydown', () => p.set(''), { once: true });
  p.enter();
  await until(() => p.doc.querySelector('[data-iui="notice"]')?.shadowRoot.textContent.includes('未确认附件消息'));
  assert.equal(p.storage.size, 0);
  p.set('重试');
  p.enter();
  assert.ok(p.get().startsWith('重试\n\n' + begin));
});

test('manual menu appends to the current draft only, once, without sending or committing a receipt', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/manual');
  const manual = p.menu.get('为当前消息附加提示词');
  let sent = 0;
  for (const event of ['submit', 'keydown', 'click']) p.doc.addEventListener(event, () => sent++);
  p.set('原问题');
  manual();
  manual();
  assert.equal(p.get().split(begin).length, 2);
  assert.ok(p.get().startsWith('原问题\n\n' + begin));
  p.set('');
  manual();
  await wait(1400);
  assert.ok(p.get().startsWith(begin) && p.get().endsWith(end));
  assert.equal(sent, 0);
  assert.equal(p.storage.size, 0);
  p.toggle();
  assert.equal(p.menu.has('为当前消息附加提示词'), false);
});

test('a TXT-only first send uses the same turn, keeps the attachment and folds just the prompt', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/file', `
    <main></main><form>
      <div class="preview"><span>请为我构建一个可…</span><span>TXT</span><span>5.77 KB</span></div>
      <textarea id="chat-input"></textarea><button type="button" data-testid="send-button">发送</button>
    </form>`);
  const card = p.doc.querySelector('.preview');
  const sent = [];
  p.doc.querySelector('button').addEventListener('click', () => {
    sent.push(p.get());
    const bubble = p.doc.createElement('div');
    bubble.className = 'ds-message';
    const message = p.doc.createElement('div');
    message.textContent = p.get();
    bubble.append(card, message);
    p.doc.querySelector('main').append(bubble);
    p.set('');
  });
  p.doc.querySelector('button').click();
  await until(() => p.doc.querySelector('[data-iui="prompt"]'));
  assert.equal(sent.length, 1);
  assert.ok(sent[0].startsWith(begin + '\n') && sent[0].endsWith(end));
  assert.ok(sent[0].length > 16000);
  assert.equal(card.textContent, '请为我构建一个可…TXT5.77 KB');
  assert.equal(card.closest('[style*="display: none"]'), null);
  assert.equal(p.doc.querySelector('[data-iui="prompt"]').shadowRoot.querySelector('.question').textContent, '');
  p.set('接着说');
  p.enter();
  assert.equal(p.get(), '接着说');
});

test('only current files count, upload controls, other forms, hidden previews and history do not', t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/empty', `
    <main><div class="ds-message"><div data-testid="attachment">历史 TXT 5.77 KB</div></div></main>
    <form><div class="file-preview">旧文件.txt</div></form>
    <form><textarea id="chat-input"></textarea>
      <input type="file" hidden><button type="button" aria-label="上传附件">TXT 10MB</button>
      <div hidden><div data-testid="attachment">旧文件 TXT 2 KB</div></div>
      <div data-status="failed" class="file-preview">失败 TXT 3KB</div>
      <button type="button" data-testid="send-button">发送</button>
    </form>`);
  p.set('\u200b');
  p.enter();
  p.doc.querySelector('[data-testid="send-button"]').click();
  assert.equal(p.get(), '\u200b');
  p.set('');
  const input = p.doc.querySelector('[type="file"]');
  Object.defineProperty(input, 'files', {value: {length: 1, get 0() { throw Error('file data accessed'); }}});
  p.enter({shiftKey: true});
  assert.equal(p.get(), '');
  p.enter();
  assert.ok(p.get().startsWith(begin));
  p.toggle();
  assert.equal(p.get(), '');
});

for (const type of ['click', 'keydown', 'submit']) {
  test('Doubao waits for a nested controlled editor, then submits once via ' + type, async t => {
    const p = page(t, 'https://doubao.com/chat/123', `
      <main></main><form><div data-testid="chat_input_input"><div contenteditable="true"></div>
        <div style="display:none"><textarea></textarea></div></div>
        <section><button type="submit" data-testid="chat_input_send_button"><span>发送</span></button></section>
      </form><textarea aria-label="其他消息"></textarea>`);
    const target = type === 'click' ? p.doc.querySelector('button') : type === 'keydown' ? p.editor : p.doc.querySelector('form');
    const sent = [];
    let state = '火星基地';
    p.set(state);
    p.editor.addEventListener('input', () => {
      const draft = p.get();
      queueMicrotask(() => { state = draft; });
    });
    target.addEventListener(type, e => {
      e.preventDefault();
      sent.push(state);
      p.set('');
    });
    if (type === 'click') p.doc.querySelector('span').click();
    else if (type === 'keydown') p.enter();
    else target.requestSubmit();
    p.enter();
    await until(() => p.storage.size);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].startsWith('火星基地\n\n' + begin));
    assert.ok(sent[0].endsWith(end));
    p.set('继续');
    p.enter();
    assert.ok(!p.get().includes(begin));
  });
}

test('Doubao never replays an attachment send after removal, or a draft after editing', async t => {
  const p = page(t, 'https://www.doubao.com/chat/d', `
    <form><div data-testid="attachment">模拟.txt</div>
      <textarea data-testid="chat_input_input"></textarea><button type="button" id="flow-end-msg-send">发送</button>
    </form>`);
  const button = p.doc.querySelector('button');
  const sent = [];
  button.onclick = () => sent.push(p.get());
  button.click();
  assert.ok(p.get().startsWith(begin));
  p.doc.querySelector('[data-testid="attachment"]').remove();
  await until(() => p.get() === '');
  assert.deepEqual(sent, []);
  p.set('旧草稿');
  button.click();
  p.set('新草稿');
  await wait(100);
  assert.equal(p.get(), '新草稿');
  assert.deepEqual(sent, []);
  assert.equal(p.storage.size, 0);
  button.click();
  await until(() => sent.length);
  assert.ok(sent[0].startsWith('新草稿\n\n' + begin));
});

test('a stale site send containing only the original text is not recorded as injected', async t => {
  const p = page(t, 'https://doubao.com/chat/stale', `
    <main></main><form><textarea data-testid="chat_input_input"></textarea></form>`);
  p.set('模拟器');
  p.editor.addEventListener('keydown', () => {
    p.set('');
    p.doc.querySelector('main').innerHTML = '<div data-testid="send_message"><div>模拟器</div><button>复制</button></div>';
  }, {once:true});
  p.enter();
  await until(() => p.doc.querySelector('[data-iui="notice"]'));
  assert.equal(p.storage.size, 0);
  p.set('重试');
  p.enter();
  assert.ok(p.get().startsWith('重试\n\n' + begin));
});

test('a deferred send is cancelled on navigation, and a truncated insert remains retryable', async t => {
  const p = page(t, 'https://doubao.com/chat/first', `
    <form><textarea data-testid="chat_input_input"></textarea><button type="button" id="flow-end-msg-send">发送</button></form>`);
  const button = p.doc.querySelector('button');
  const sent = [];
  button.onclick = () => sent.push(p.get());
  p.set('原文');
  button.click();
  p.w.history.pushState({}, '', '/chat/other');
  await until(() => p.get() === '原文');
  assert.equal(p.storage.size, 0);
  button.click();
  p.set(p.get().slice(0, 400));
  await until(() => p.get() === '原文');
  assert.deepEqual(sent, []);
  assert.equal(p.storage.size, 0);
  button.click();
  await until(() => sent.length);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].startsWith('原文\n\n' + begin) && sent[0].endsWith(end));
});

for (const type of ['click', 'keydown']) {
  test('async rich editor sees the updated prompt exactly once via ' + type, async t => {
    const p = page(t, 'https://www.kimi.com/chat/async',
      '<main><div data-lexical-editor="true" contenteditable="true"></div><button class="send-button">发送</button></main>');
    p.set('原始问题');
    let state = p.get();
    const sent = [];
    const target = type === 'keydown' ? p.editor : p.doc.querySelector('button');
    p.editor.addEventListener('input', () => queueMicrotask(() => { state = p.get(); }));
    target.addEventListener(type, () => { sent.push(state); p.set(''); });
    if (type === 'keydown') p.enter(); else target.click();
    await until(() => p.storage.size);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].startsWith('原始问题\n\n' + begin));
    assert.ok(sent[0].endsWith(end));
    p.set('下一问');
    state = p.get();
    if (type === 'keydown') p.enter(); else target.click();
    assert.deepEqual(sent.slice(1), ['下一问']);
  });
}

test('history renders the mortgage reply with nested declarations, text attributes, chart and annual rows', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/mortgage');
  const source = `// @intelligent-ui
<column gap={5}>
  <title size="xl" text="房贷计算器：等额本金 vs 等额本息" />
  {@body const [loanAmount, setLoanAmount] = DIL.useState(1000000)}
  {@body const [annualRate, setAnnualRate] = DIL.useState(3.85)}
  {@body const [years, setYears] = DIL.useState(30)}
  {@body const n = years * 12}
  {@body const r = annualRate / 100 / 12}
  {@body const equalPayment = r === 0 ? loanAmount / n : loanAmount * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1)}
  {@body const yearlySchedule = DIL.useMemo(() => {
    const rows = [];
    for (let y = 1; y <= years; y++) rows.push({year:y, payment:Math.round(equalPayment) * 12});
    return rows;
  }, [years, equalPayment])}
  {@body const fmt = v => "¥" + Math.round(v).toLocaleString("zh-CN")}
  <card>
    <label text="贷款金额" />
    <text text={fmt(loanAmount)} bold />
    <slider min={100000} max={10000000} step={50000} value={loanAmount} onChange={setLoanAmount} />
    <slider min={0} max={10} step={0.05} value={annualRate} onChange={setAnnualRate} />
    <slider min={1} max={40} step={1} value={years} onChange={setYears} />
    <button onClick={() => { setLoanAmount(2000000); setAnnualRate(4.2); setYears(25); }}>改善</button>
  </card>
  <caption text="每月月供" />
  <title size="lg" text={fmt(equalPayment)} />
  <badge text="月供固定" />
  <Chart content={{chartType:"bar", xKey:"year", series:[{dataKey:"payment"}], data:yearlySchedule}} />
  <table>{#each yearlySchedule as row}
    <table-row><table-cell><text text={"第 " + row.year + " 年"} /></table-cell></table-row>
  {/each}</table>
</column>`;
  const block = addCode(p, source);
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  const values = () => [...root(p).querySelectorAll('input[type=range]')].map(el => el.value);
  const rows = () => root(p).querySelectorAll('[role=row]');
  await until(() => root(p).getAttribute('aria-busy') === 'false');
  assert.equal(root(p).querySelector('.dil-title-xl').textContent, '房贷计算器：等额本金 vs 等额本息');
  assert.equal(root(p).querySelector('.dil-label').textContent, '贷款金额');
  assert.equal(root(p).querySelector('.dil-caption').textContent, '每月月供');
  assert.equal(root(p).querySelector('.dil-badge').textContent, '月供固定');
  assert.equal(root(p).querySelector('.dil-title-lg').textContent, '¥4,688');
  assert.deepEqual(values(), ['1000000', '3.85', '30']);
  assert.ok(root(p).querySelector('svg'));
  assert.equal(rows().length, 30);
  assert.equal(rows()[29].textContent, '第 30 年');
  root(p).querySelector('.dil-button').click();
  await until(() => rows().length === 25);
  assert.deepEqual(values(), ['2000000', '4.2', '25']);
  assert.equal(root(p).querySelector('.dil-title-lg').textContent, '¥10,779');
  panel(p).querySelector('button').click();
  assert.equal(block.pre.style.display, '');
  assert.equal(block.code.textContent, source);
  panel(p).querySelector('button').click();
  assert.equal(rows().length, 25);
  assert.equal(p.get(), '');
  assert.equal(p.storage.size, 0);
});

test('nested declarations retain source order and live slider state while the reply streams', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/streamed');
  const prefix = `{@body const initial = 7}
<column>
  <card>
    {@body const [qty,setQty] = DIL.useState(initial)}
    <slider min={1} max={20} value={qty} onChange={setQty}/>
    <title text={qty > 1 ? "件数 " + qty : "单件"} size="sm" />
  </card>
  {@body const rows = DIL.useMemo(() => {
    const row = { price: 3, qty };`;
  const block = addCode(p, prefix);
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p).textContent.includes('件数 7'));
  const slider = root(p).querySelector('input');
  slider.value = '9';
  slider.dispatchEvent(new p.w.Event('input', { bubbles: true }));
  await until(() => root(p).textContent.includes('件数 9'));
  block.code.textContent += `
    return [row];
  }, [qty])}
  {#each rows as row}<text text={row.price * row.qty} />{/each}
</column>`;
  await until(() => root(p).getAttribute('aria-busy') === 'false' && root(p).textContent.includes('27'));
  assert.equal(root(p).querySelector('input'), slider);
  assert.equal(slider.value, '9');
  assert.equal(panel(p).querySelector('.error').textContent, '');
});

test('text conversion respects literal examples, existing children, branches and loop scope', async t => {
  const p = page(t, 'https://chatgpt.com/c/scopes');
  addCode(p, `<column>
    {@body const flag = "外层"}
    <title text="忽略">保留原文</title>
    <caption text="{flag} <button>示例</button>"/>
    <code><text text="示例"/>{@body const flag = 5}</code>
    {#if false}<card>{@body const flag = "条件内"}</card>{:else}<badge text={flag}/>{/if}
    {#each [1,2] as item}<column>{@body const flag = item}<label text={flag + item}/></column>{/each}
  </column>`);
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p).querySelector('.dil-badge'));
  assert.equal(root(p).querySelector('.dil-title').textContent, '保留原文');
  assert.equal(root(p).querySelector('.dil-caption').textContent, '{flag} <button>示例</button>');
  assert.equal(root(p).querySelector('button'), null);
  assert.equal(root(p).querySelector('.dil-code').textContent, '<text text="示例"/>{@body const flag = 5}');
  assert.equal(root(p).querySelector('.dil-badge').textContent, '外层');
  assert.deepEqual([...root(p).querySelectorAll('.dil-label')].map(label => label.textContent), ['2', '4']);
});

test('diagnostic positions include the signature line, preserve working siblings and clear on recovery', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/diagnostics');
  const block = addCode(p, '// @intelligent-ui\n<card>\n<title text={privateName + }/><badge text="可用"/>\n</card>');
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  const error = () => panel(p).querySelector('.error').textContent;
  await until(() => error().includes('语法错误'));
  assert.match(error(), /第 3 行，第 13 列/);
  assert.doesNotMatch(error(), /privateName/);
  assert.equal(root(p).querySelector('.dil-badge').textContent, '可用');
  assert.equal(block.pre.style.display, 'none');
  block.code.textContent = '// @intelligent-ui\n<card><title text={missing.key}/></card>';
  await until(() => error().includes('计算失败'));
  assert.match(error(), /第 2 行，第 19 列/);
  block.code.textContent = '// @intelligent-ui\n<card><title text="恢复"/></card>';
  await until(() => root(p).textContent.includes('恢复'));
  assert.equal(error(), '');
});

test('the active reply stays live through pauses and finalizes on a site status change alone', async t => {
  const p = page(t, 'https://claude.ai/chat/long');
  const block = addCode(p, '<column><title>火星基地</title><text>半句');
  block.outer.dataset.isStreaming = 'true';
  await until(() => root(p)?.textContent.includes('火星基地'));
  const original = root(p);
  await wait(1700);
  assert.equal(original.getAttribute('aria-busy'), 'true');
  assert.equal(panel(p).querySelector('.error').textContent, '');
  block.code.textContent += '完成</text></column>';
  await until(() => original.textContent.includes('半句完成'));
  block.outer.dataset.isStreaming = 'false';
  await until(() => original.getAttribute('aria-busy') === 'false', 600);
  assert.equal(root(p), original);
  assert.equal(panel(p).querySelector('.error').textContent, '');
});

test('a stop button defers completion and a failed memo preserves later controls and the source choice', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/mars');
  const stop = p.doc.createElement('button');
  stop.setAttribute('aria-label', '停止生成');
  p.doc.body.append(stop);
  const header = `// @intelligent-ui
<column>
<title>能源调度</title>
{/* 状态声明 */}
{@body const [cap,setCap] = DIL.useState(1200)}
{@body const sim = DIL.useMemo(() => {
  for (let h = 0; h < 48; h++) { const effStorageCap = cap }
  return {effStorageCap}
}, [cap])}`;
  const block = addCode(p, header);
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p).textContent.includes('能源调度'));
  const problem = () => panel(p).querySelector('.error').textContent;
  block.code.textContent += `
<text>{sim.effStorageCap}</text>
<slider min={200} max={5000} value={cap} onChange={setCap} label="容量"/>
</column>`;
  await until(() => root(p).querySelector('input'));
  const slider = root(p).querySelector('input');
  assert.equal(slider.value, '1200');
  await wait(1600);
  assert.equal(root(p).getAttribute('aria-busy'), 'true');
  assert.equal(problem(), '');
  stop.remove();
  await until(() => problem().includes('计算失败'), 600);
  assert.match(problem(), /第 6 行，第 1 列/);
  assert.equal(block.pre.style.display, 'none');
  slider.value = '1500';
  slider.dispatchEvent(new p.w.Event('input', { bubbles: true }));
  await wait(25);
  panel(p).querySelector('button').click();
  assert.equal(block.pre.style.display, '');
  block.code.textContent = block.code.textContent.replace('return {effStorageCap}', 'return {effStorageCap:cap}');
  block.outer.dataset.messageStatus = 'finished';
  await until(() => problem() === '' && root(p).querySelector('.dil-text')?.textContent === '1500');
  assert.equal(block.pre.style.display, '');
  panel(p).querySelector('button').click();
  assert.equal(root(p).querySelector('input'), slider);
  assert.equal(slider.value, '1500');
});

for (const [url, editor, button] of sites) {
  test(`native disclosure and DIL controls survive streamed rows on ${url}`, async t => {
    const p = page(t, 'https://' + url, `<main></main><form>${editor}${button}</form>`);
    await checkDisclosure(p);
  });
}

async function checkDisclosure(p) {
  const prefix = `// @intelligent-ui
<section>
  {@body const [hours,setHours] = DIL.useState(2)}
  {@body const [power,setPower] = DIL.useState(30)}
  {@body const [on,setOn] = DIL.useState(true)}
  <h2>基地运行</h2>
  <details open><summary>查看明细</summary>
    <select value={hours} onChange={setHours}>
      {#each [1,2,3] as n}<option value={n}>{n} 小时</option>{/each}
    </select>
    <input type="range" label="功率" min={0} max={50} step={1} value={power} onChange={setPower}>
    <input type=checkbox checked={on} onChange={setOn}>
    <table><thead><tr><th>小时</th><th>发电量</th></tr></thead>
    <tbody><tr><td>第 {hours} 小时</td><td>{on ? hours*power : 0} kWh</td></tr>`;
  const block = addCode(p,prefix);
  block.outer.dataset.streaming = 'true';
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p).querySelectorAll('.dil-table-row').length === 2);
  const rootNode=root(p), details=rootNode.querySelector('details'), summary=details.querySelector('summary');
  const select=details.querySelector('.dil-select select');
  const slider=details.querySelector('.dil-slider input'), checkbox=details.querySelector('.dil-checkbox input');
  const output=()=>details.querySelector('[data-d-component="tbody"] .dil-table-cell:last-child').textContent;
  assert.equal(details.open,true);
  assert.ok(rootNode.querySelector('.dil-title-xl'));
  assert.ok(details.querySelector('.dil-table-header'));
  assert.equal(select.options.length,3);
  assert.equal(select.parentElement.textContent,select.textContent);
  assert.equal(output(),'60 kWh');
  select.value='3';
  select.dispatchEvent(new p.w.Event('change',{bubbles:true}));
  await until(() => output()==='90 kWh');
  slider.value='41';
  slider.dispatchEvent(new p.w.Event('input',{bubbles:true}));
  await until(() => output()==='123 kWh');
  checkbox.click(); await until(() => output()==='0 kWh');
  checkbox.click(); await until(() => output()==='123 kWh');
  summary.click();
  assert.equal(details.open,false);
  block.code.textContent += '<tr><td>合计</td><td>{hours * power} kWh</td></tr></tbody></table></details></section>';
  block.outer.dataset.streaming = 'false';
  await until(() => rootNode.textContent.includes('合计') && rootNode.getAttribute('aria-busy') === 'false');
  assert.equal(rootNode.querySelector('details'),details);
  assert.equal(details.open,false);
  summary.click();
  assert.equal(details.open,true);
  assert.equal(details.querySelector('select'),select);
  assert.equal(select.value,'3');
  assert.equal(details.querySelector('.dil-slider input'),slider);
  assert.equal(slider.value,'41');
  assert.equal(checkbox.checked,true);
  assert.ok(details.textContent.includes('合计123 kWh'));
  assert.equal(details.querySelectorAll('.dil-table-row').length,3);
  assert.equal(rootNode.querySelector('.dil-widget-unresolved'),null);
  assert.equal(panel(p).querySelector('.error').textContent,'');
  assert.equal(block.pre.style.display,'none');
}

test('a bad native chart and a duplicate declaration do not replace live controls or switch to source', async t => {
  const p = page(t, 'https://chat.deepseek.com/a/chat/s/faults');
  const source = `// @intelligent-ui
{@body const [n,setN]=DIL.useState(1)}
<column><title>发电量</title><chart data={[null]}/>
<button onClick={()=>{setN(99); GenUI.issueNewTurn("不应写入"); missing()}}>失败</button>
<button onClick={()=>setN(n+1)}>增加</button><text>数值{n}</text></column>`;
  const block = addCode(p,source);
  block.outer.dataset.streaming = 'false';
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  await until(() => root(p)?.querySelectorAll('button').length === 2);
  const error = () => panel(p).querySelector('.error').textContent;
  const [fail, add] = root(p).querySelectorAll('button');
  assert.match(root(p).textContent, /发电量图表暂时不可用失败增加数值1/);
  assert.equal(error(), '');
  fail.click();
  await until(() => error().includes('保留原状态'));
  assert.equal(p.get(), '');
  assert.match(root(p).textContent, /数值1/);
  add.click();
  await until(() => root(p).textContent.includes('数值2') && !error());
  block.outer.dataset.streaming = 'true';
  block.code.textContent += '\n{@body const n=4}';
  await wait(150);
  assert.equal(root(p).querySelectorAll('button')[1], add);
  block.outer.dataset.streaming = 'false';
  await until(() => error().includes('保留上次结果'));
  assert.match(error(), /第 6 行，第 1 列/);
  assert.equal(block.pre.style.display,'none');
  add.click();
  await until(() => root(p).textContent.includes('数值3'));
  block.code.textContent = source.replace('[null]', '[{name:"A",value:7},null]');
  await until(() => root(p).querySelector('.dil-chart-bar') && !error());
  assert.equal(root(p).querySelectorAll('button')[1], add);
  assert.match(root(p).textContent, /数值3/);
});

test('Doubao grouped declarations retain working presets and report the memo line on failure', async t => {
  const p = page(t, 'https://doubao.com/chat/mars');
  const block = addCode(p, `// @intelligent-ui
{@body
const [solarCap, setSolarCap] = DIL.useState(300);
function runSim() {
  const cum = {habitat: solarCap * 48};
  return {cum, logs: []};
}
const sim = DIL.useMemo(() => {
  const main = runSim();
  return {cum, logs};
}, [solarCap]);
function applyPreset(p) {setSolarCap(p === "expand" ? 800 : 300);}
const filteredLogs = sim.logs.filter(l => true);
}
<column><title>能源调度</title><text>{solarCap} kW</text>
<slider value={solarCap} onChange={setSolarCap} min={100} max={1000}/>
<button onClick={() => applyPreset("dust2")">两天沙尘暴</button>
<button onClick={() => applyPreset("normal")}>正常</button>
<button onClick={() => applyPreset("expand")">扩建基地</button>
<text>{sim.cum.habitat}</text><title>运行日志</title></column>`);
  block.outer.dataset.streaming = 'false';
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  const error = () => panel(p).querySelector('.error').textContent;
  await until(() => root(p).textContent.includes('运行日志'));
  assert.match(error(), /第 8 行，第 1 列 · 计算失败/);
  assert.match(root(p).textContent, /两天沙尘暴正常扩建基地—运行日志/);
  const slider = root(p).querySelector('input');
  root(p).querySelectorAll('button')[2].click();
  await until(() => slider.value === '800');
  block.code.textContent = block.code.textContent.replace('return {cum, logs};', 'return main;');
  await until(() => root(p).textContent.includes('38400') && !error());
  assert.equal(root(p).querySelector('input'), slider);
  assert.equal(block.pre.style.display, 'none');
});

test('a memo warning clears on successful interaction without replacing the source', async t => {
  const p = page(t, 'https://chatgpt.com/c/repair');
  const block = addCode(p, `{@body const [enabled,setEnabled] = DIL.useState(false)}
{@body const data = DIL.useMemo(() => enabled ? 42 : unknown.x, [enabled])}
<text>{data}</text><button onClick={()=>setEnabled(true)}>恢复</button>`);
  block.outer.dataset.streaming = 'false';
  await until(() => sdk(p)?.querySelector('iframe'));
  connectWorker(p);
  const problem = () => panel(p).querySelector('.error').textContent;
  await until(() => problem().includes('计算失败'));
  root(p).querySelector('button').click();
  await until(() => root(p).textContent.includes('42') && problem() === '');
  assert.equal(block.pre.style.display, 'none');
});
