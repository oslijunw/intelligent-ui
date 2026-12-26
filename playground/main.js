import { mount } from '../dist/intelligent-ui.esm.js';

const byId = id => document.getElementById(id);
const demo = byId('demo'), code = byId('code'), lines = byId('lines'), state = byId('state');
const play = byId('play'), finish = byId('finish'), reset = byId('reset'), copy = byId('copy');
const codeTab = byId('codeTab'), stateTab = byId('stateTab'), status = byId('status');
const progress = document.querySelector('progress'), answer = byId('answer');
const drafts = new Map();
let view, current, controller, stream, tick, original;
let pendingEdit, copyTimer, replacing = false;

function setStatus(text) { status.textContent = text; }
function showState(data) { state.textContent = JSON.stringify(data, null, 2); }
function syncLines() {
  lines.textContent = Array.from({ length: code.value.split('\n').length }, (_, i) => i + 1).join('\n');
  lines.scrollTop = code.scrollTop;
}
function showTab(showCode) {
  code.parentElement.hidden = !showCode;
  state.hidden = showCode;
  codeTab.setAttribute('aria-pressed', String(showCode));
  stateTab.setAttribute('aria-pressed', String(!showCode));
  if (showCode) syncLines();
}
function fresh(initialState) {
  view?.destroy();
  answer.replaceChildren();
  answer.parentElement.scrollTop = 0;
  showState(initialState ?? {});
  view = mount(answer, {
    initialState,
    onStateChange: event => {
      if (!event.signal.aborted) showState(event.state);
    },
    onDiagnostic: event => {
      if (event.level !== 'warn' && event.level !== 'error') return;
      const position = event.location ? '第 ' + event.location.line + ' 行 · ' : '';
      setStatus(position + event.code);
    },
    onError: event => setStatus(event.message),
    onAction: async action => {
      if (action.type === 'copy') await navigator.clipboard.writeText(action.params.text);
      else setStatus(action.type === 'open_url' ? '打开链接请求' : '继续对话请求');
    },
  });
}
function render(text, streaming = false) {
  setStatus('');
  view.update({ messageId: current, text, streaming });
  if (!streaming) showState(view.getState());
}
function stop() {
  cancelAnimationFrame(tick);
  cancelAnimationFrame(pendingEdit);
  stream = undefined;
  play.textContent = '模拟流式';
  finish.hidden = progress.hidden = true;
  code.readOnly = false;
}
function showComplete() {
  stop();
  render(code.value);
}
function advance(now) {
  if (!stream || stream.paused) return;
  const elapsed = now - stream.last;
  if (elapsed >= 45) {
    stream.last = now;
    stream.offset += Math.min(elapsed, 120) * 1.35 * Number(byId('speed').value);
    let end = Math.floor(stream.offset);
    if (end >= code.value.length) return showComplete();
    if (/[\uD800-\uDBFF]/.test(code.value[end - 1])) end--;
    progress.value = end / code.value.length;
    render(code.value.slice(0, end), true);
  }
  tick = requestAnimationFrame(advance);
}
function toggleStream() {
  if (!code.value.length) return;
  if (!stream) {
    stop();
    fresh();
    code.readOnly = true;
    finish.hidden = progress.hidden = false;
    progress.value = 0;
    stream = { offset: 0, paused: true };
  }
  stream.paused = !stream.paused;
  play.textContent = stream.paused ? '继续播放' : '暂停';
  if (stream.paused) cancelAnimationFrame(tick);
  else {
    stream.last = performance.now();
    tick = requestAnimationFrame(advance);
  }
}
async function loadExample() {
  const id = demo.value;
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  if (current) drafts.set(current, { text: code.value, state: view.getState() });
  stop();
  view?.destroy();
  view = current = undefined;
  code.disabled = play.disabled = copy.disabled = reset.disabled = true;
  code.value = '';
  syncLines();
  showState({});
  setStatus('加载中…');
  try {
    const response = await fetch('../examples/' + id + '.dil', { signal });
    if (!response.ok) throw new Error();
    const source = await response.text();
    if (signal.aborted) return;
    current = id;
    original = source;
    const draft = drafts.get(id);
    code.value = draft?.text ?? original;
    code.scrollTop = code.scrollLeft = 0;
    showTab(true);
    fresh(draft?.state);
    code.disabled = play.disabled = copy.disabled = reset.disabled = false;
    showComplete();
    history.replaceState(null, '', '#' + current);
  } catch {
    if (!signal.aborted) setStatus('示例加载失败，请重新选择');
  }
}
code.addEventListener('scroll', () => { lines.scrollTop = code.scrollTop; });
code.addEventListener('beforeinput', () => {
  replacing = code.selectionStart === 0 && code.selectionEnd === code.value.length;
});
code.addEventListener('input', () => {
  syncLines();
  cancelAnimationFrame(pendingEdit);
  // Replacing the whole document starts a new state scope. Small edits keep
  // existing controls and streamed updates use the same mounted instance.
  if (replacing || !code.value.trim()) fresh();
  replacing = false;
  pendingEdit = requestAnimationFrame(() => render(code.value));
});
codeTab.onclick = () => showTab(true);
stateTab.onclick = () => showTab(false);
play.onclick = toggleStream;
finish.onclick = showComplete;
reset.onclick = () => {
  stop();
  code.value = original;
  code.scrollTop = code.scrollLeft = 0;
  syncLines();
  fresh();
  showComplete();
};
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(state.hidden ? code.value : state.textContent);
    copy.textContent = '已复制';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copy.textContent = '复制'; }, 1300);
  } catch { setStatus('复制失败，请手动复制'); }
};
demo.onchange = loadExample;
try {
  const response = await fetch('../examples/index.json');
  if (!response.ok) throw new Error();
  const entries = await response.json();
  demo.replaceChildren(...entries.map(({ title, id }) => new Option(title, id)));
  const requested = location.hash.slice(1);
  demo.value = entries.some(e => e.id === requested) ? requested : 'district';
  demo.disabled = false;
  await loadExample();
} catch { setStatus('示例列表加载失败，请刷新'); }
