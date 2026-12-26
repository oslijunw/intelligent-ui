import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileSource } from '../src/compiler';
vi.mock('../src/sandbox', async () => {
  const { default: harness } = await import('./worker-harness.cjs');
  return { createSandbox: (callbacks: any) => new harness.TestSandbox(callbacks) };
});
import { componentNames, mount } from '../src/index';
import type { Options } from '../src/policy';

const views: ReturnType<typeof mount>[] = [];
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
const create = (options: Options = {}) => {
  const container = document.createElement('div'); document.body.append(container);
  const view = mount(container, options); views.push(view);
  return { view, root: container.firstElementChild!.shadowRoot! };
};
afterEach(() => { views.splice(0).forEach(view => view.destroy()); document.body.replaceChildren(); vi.restoreAllMocks(); });
const feeTable = '<table><table-row><table-cell>Q_PD_FEE_FAIL<br/>**100元/月** · 销售品v2</table-cell><table-cell><badge color="danger">未通过</badge></table-cell></table-row></table>';

describe('bounded HTML compatibility in DIL messages', () => {
  it('displays an uppercase IMG with attributes as an image and keeps its following text', async () => {
    const errors = vi.fn(), resolveAsset = vi.fn(async () => ({ url: 'https://example.org/KeepCase.JPG', mimeType: 'image/jpeg' }));
    const { view, root } = create({ onError: errors, resolveAsset });
    const source = '<CARD><IMG src="attachment://att_photo" alt="照片"><TEXT>图片下面的文字</text></card>';
    view.update({ messageId: 'image', text: source }); await flush();
    expect(root.querySelector('img')?.src).toBe('https://example.org/KeepCase.JPG');
    expect(root.querySelector('img')?.alt).toBe('照片');
    expect(root.querySelector('.dil-card > [data-d-component="text"]')?.textContent).toBe('图片下面的文字');
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
    const restored = create({ resolveAsset });
    restored.view.update({ messageId: 'image', text: source }); await flush();
    expect(restored.root.querySelector('img')?.src).toBe('https://example.org/KeepCase.JPG');
    expect(restored.root.querySelector('[data-d-component="text"]')?.textContent).toBe('图片下面的文字');
  });

  it.each([false, true])('renders the actual fee table and restores history (host Markdown: %s)', async trusted => {
    const errors = vi.fn();
    const options: Options = { onError: errors };
    if (trusted) options.markdownRenderer = (node, source) => { node.textContent = source; };
    const { view, root } = create(options);
    view.update({ messageId: 'fee', text: feeTable }); await flush();
    const cell = root.querySelector('[data-d-component="table-cell"]')!;
    expect(cell.querySelectorAll('br')).toHaveLength(1);
    expect(cell.querySelector('strong')?.textContent).toBe('100元/月');
    expect(cell.textContent).toBe('Q_PD_FEE_FAIL100元/月 · 销售品v2');
    expect(root.querySelector('[role="status"]')).toBeNull(); expect(errors).not.toHaveBeenCalled();
    const restored = create(options);
    restored.view.update({ messageId: 'fee', text: feeTable }); await flush();
    expect(restored.root.querySelector('.dil-root')?.innerHTML).toBe(root.querySelector('.dil-root')?.innerHTML);
  });

  it.each(['<br>', '<br/>', '<br />', '<br></br>'])('retains following text and siblings for %s', async br => {
    const { view, root } = create();
    view.update({ messageId: 'break', text: `<div><span>前${br}后</span><p>下一段</p></div><text>末尾</text>` }); await flush();
    expect(root.querySelector('[data-d-component="div"] > span')?.textContent).toBe('前后');
    expect(root.querySelector('span > br')).not.toBeNull(); expect(root.querySelector('p')?.textContent).toBe('下一段');
    expect(root.querySelector('.dil-root')?.textContent).toBe('前后下一段末尾');
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('keeps input state and instance across streamed aliases and the final update', async () => {
    const source = '{@body const [n,setN] = DIL.useState(1)}<input value={n} type="number" onChange={setN}/><div><span>{n}<br></br>后</span><hr><p>尾</p></div>';
    const { view, root } = create(); const start = source.indexOf('<div>');
    view.update({ messageId: 'stream', text: source.slice(0, start), streaming: true }); await flush();
    const input = root.querySelector('input')!;
    input.value = '7'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    for (let i = start; i <= source.length; i++) {
      view.update({ messageId: 'stream', text: source.slice(0, i), streaming: true }); await flush();
      expect(root.querySelector('input')).toBe(input);
    }
    view.update({ messageId: 'stream', text: source, streaming: false }); await flush();
    expect(view.getState()).toMatchObject({ n: 7 });
    expect(root.querySelector('[data-d-component="span"]')?.textContent).toBe('7后');
    expect(root.querySelectorAll('br')).toHaveLength(1); expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it.each(['<img alt="图片">', '<img alt="图片"/>', '<img alt="图片"></img>', '<hr>', '<hr/>', '<hr></hr>'])('treats %s as an empty element without consuming its sibling', async tag => {
    const { view, root } = create();
    view.update({ messageId: 'empty', text: `<div>${tag}<span>后续内容</span></div>` }); await flush();
    const parent = root.querySelector('[data-d-component="div"]')!;
    expect(parent.children).toHaveLength(2);
    expect(parent.lastElementChild?.textContent).toBe('后续内容');
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('supports text formatting, paragraphs and nested lists', async () => {
    const { view, root } = create(); const tags = ['b', 'strong', 'i', 'em', 'small', 'sub', 'sup'];
    view.update({ messageId: 'text', text: '<div><p>第一段</p><p>' + tags.map(t => `<${t}>${t}</${t}>`).join('') + '</p><ol><li>第一项<ul><li>子项</li></ul></li><li>第二项</li></ol></div>' }); await flush();
    for (const tag of tags) { expect(root.querySelector(tag)?.textContent).toBe(tag); expect(componentNames).toContain(tag); }
    expect(root.querySelectorAll('p')).toHaveLength(2);
    expect(root.querySelector('ol > li > ul > li')?.textContent).toBe('子项');
    expect(root.querySelector('ol')?.classList.contains('dil-list-number')).toBe(true);
    expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('reuses image resources and link URL handling without forwarding HTML attributes', async () => {
    const resolveAsset = vi.fn(async () => ({ url: 'https://example.org/verified.png', mimeType: 'image/png' }));
    const { view, root } = create({ resolveAsset });
    view.update({ messageId: 'assets', text: '<img src="attachment://att_photo" alt="示意图" onerror="alert(1)" style="position:fixed"/><a href="https://example.org" onclick="alert(1)">来源</a><a href="javascript:alert(1)">无效链接</a><hr/>' }); await flush();
    expect(resolveAsset).toHaveBeenCalledTimes(1);
    const image = root.querySelector('img')!;
    expect(image.src).toBe('https://example.org/verified.png'); expect(image.alt).toBe('示意图');
    expect(image.hasAttribute('onerror')).toBe(false); expect(image.style.position).toBe('');
    const links = root.querySelectorAll('a');
    expect(links[0].getAttribute('href')).toBe('https://example.org');
    expect(links[0].hasAttribute('onclick')).toBe(false); expect(links[1].hasAttribute('href')).toBe(false);
    expect(root.querySelector('.dil-divider')).not.toBeNull(); expect(root.querySelector('.dil-widget-unresolved')).toBeNull();
  });

  it('silently skips empty style tags between components and reports styles with CSS', async () => {
    const errors = vi.fn();
    const { view, root } = create({ onError: errors });
    const showStyle = async (content: string) => {
      view.update({ messageId: 'style', text: `<text>前</text><style>${content}</style><text>后</text>` });
      await flush();
    };
    for (const content of ['', '   ', '\n\t']) {
      await showStyle(content);
      expect(root.querySelector('.dil-root')?.textContent).toBe('前后');
      expect(root.querySelector('[data-d-component="style"]')).toBeNull();
    }
    expect(errors).not.toHaveBeenCalled();

    await showStyle('.result { color: red; }');
    expect(root.querySelector('[data-d-component="style"] [role="status"]')?.textContent).toBe('不支持的标签：<style>');
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ code: 'unsupported-tag' }));
  });

  it('honors trusted overrides and distinguishes unknown tags from host components', async () => {
    const errors = vi.fn(); const { view, root } = create({ onError: errors, renderers: {
      'my-widget': () => ({ node: document.createElement('section'), update() {} }),
    } });
    view.update({ messageId: 'unknown', text: '<my-widget>已注册</my-widget><missing-tag>保留<strong>正文</strong></missing-tag><MissingHost>备用文字</MissingHost>' }); await flush();
    expect(root.querySelector('section')?.textContent).toBe('已注册');
    expect(root.querySelector('[data-d-component="missing-tag"] [role="status"]')?.textContent).toBe('不支持的标签：<missing-tag>');
    expect(root.querySelector('[data-d-component="missing-tag"] strong')?.textContent).toBe('正文');
    expect(root.querySelector('[data-d-component="MissingHost"]')?.textContent).toContain('宿主组件未注册');
    expect(root.querySelector('[data-d-component="MissingHost"]')?.textContent).toContain('备用文字');
    expect(errors.mock.calls.map(([error]) => error.code)).toEqual(['unsupported-tag', 'host-component-unavailable']);
    view.update({ messageId: 'unknown', text: '<my-widget>已注册</my-widget><missing-tag>更新正文</missing-tag>' }); await flush();
    expect(root.querySelector('[data-d-component="missing-tag"]')?.textContent).toBe('不支持的标签：<missing-tag>更新正文');
  });

  it('keeps code examples literal and unsupported HTML inert', async () => {
    const { view, root } = create();
    view.update({ messageId: 'literal', text: '`<br/>`\n\n```html\n<div><img src="x"><br></div>\n```\n\n<iframe src="https://example.org">备用内容</iframe><script>notExecutable()</script>' }); await flush();
    expect(root.querySelector('pre')?.textContent).toBe('<div><img src="x"><br></div>');
    expect(root.querySelector('code')?.textContent).toBe('<br/>');
    expect(root.querySelector('br, img, iframe, script')).toBeNull();
    expect(root.querySelector('[data-d-component="iframe"]')?.textContent).toContain('备用内容');
  });

  it('preserves breaks, paragraph boundaries and lists in static fallback', async () => {
    const source = '<div><p>第一行<br>第二行</p><p>第二段 <span>行内 </span><strong>文字</strong></p><ol><li>甲</li><li>乙</li></ol><img alt="示意图"/></div>';
    const compiled = compileSource(source);
    expect(compiled.fallbackMarkdown).toContain('第一行  \n第二行');
    expect(compiled.fallbackMarkdown).toContain('第二段 行内 文字');
    expect(compiled.fallbackMarkdown).toContain('1. 甲\n2. 乙');
    expect(compileSource(feeTable).fallbackMarkdown).toContain('Q_PD_FEE_FAIL / **100元/月**');
    const { view, root } = create({ mode: 'fallback' });
    view.update({ messageId: 'static', text: source }); await flush();
    expect(root.querySelector('br')).not.toBeNull(); expect(root.querySelector('ol')?.textContent).toBe('甲乙');
    expect(root.textContent).toContain('示意图');
  });
});
