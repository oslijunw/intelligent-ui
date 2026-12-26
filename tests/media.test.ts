import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createView } from '../src/catalog';
import { validateOptions } from '../src/policy';
import type { Options, Tree } from '../src/policy';
import { resolveDefaultAsset } from '../src/resources';
import type { ResolvedAsset } from '../src/resources';

const flush = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
let root: HTMLDivElement, view: ReturnType<typeof createView>;
const start = (options: Options = {}, report = vi.fn()) => { view = createView(root, options, () => {}, undefined, undefined, report); return report; };
const media = (tag: string, src: string, extra = {}): Tree => ({ t: tag, p: { key: 'asset', src, ...extra } });
beforeEach(() => {
  root = document.createElement('div'); document.body.append(root);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
});
afterEach(() => { view?.destroy(); root.remove(); vi.restoreAllMocks(); });

describe('shared media resource pipeline', () => {
  it('retains a known source on failure and recovers when the URL changes', async () => {
    start(); view.update(media('image', 'https://media.test/missing.png', { alt: '海边', sourceHref: 'https://example.org/coast', aspectRatio: '4/3' })); await flush();
    root.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(root.querySelector('[role=status]')?.textContent).toBe('海边暂时无法显示');
    expect(root.querySelector('a')?.getAttribute('href')).toBe('https://example.org/coast');
    expect(root.querySelector('a')?.hidden).toBe(false);
    view.update(media('image', 'https://media.test/new.png', { sourceHref: 'javascript:alert(1)' })); await flush();
    root.querySelector('img')!.dispatchEvent(new Event('load'));
    expect(root.querySelector('[data-failed]')).toBeNull();
    expect(root.querySelector('img')?.hidden).toBe(false);
    expect(root.querySelector('a')).toBeNull();
  });
  it('displays HTTP and HTTPS images directly without a host resolver, fetch or import tool', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch');
    const report = start();
    for (const url of ['https://media.test/photo.jpg', 'http://media.test/photo.jpg']) {
      view.update(media('image', url, { alt: 'Direct image' })); await flush();
      const image = root.querySelector('img')!;
      expect(image.getAttribute('src')).toBe(url);
      image.click(); expect(root.querySelector('dialog img')!.getAttribute('src')).toBe(url);
      root.querySelector('dialog button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
    expect(fetcher).not.toHaveBeenCalled(); expect(report).not.toHaveBeenCalled();
  });

  it('resolves stored references without a host adapter and rejects executable or unrelated relative URLs', () => {
    for (const ref of ['attachment://att_demo', '/files/att_demo']) {
      expect(resolveDefaultAsset(ref, 'https://host.test/design/').url).toBe('https://host.test/files/att_demo');
    }
    for (const ref of ['javascript:alert(1)', 'data:image/png;base64,AA', '//other.test/a', '/admin', 'attachment://att_a/../secret', 'https://user:pass@host.test/a']) {
      expect(() => resolveDefaultAsset(ref, 'https://host.test/design/')).toThrow();
    }
    expect(() => validateOptions({ resolveAsset: 1 as any })).toThrow(/function/);
  });

  it('renders internal images with framing and an SDK preview, and clears unsafe replacements', async () => {
    const report = start();
    view.update(media('image', 'attachment://att_demo', { width: 180, aspectRatio: '3/4', fit: 'contain', objectPosition: '50% 25%', radius: 'xl', alt: 'Example' }));
    await flush();
    const image = root.querySelector('img')!;
    expect(image.getAttribute('src')).toContain('/files/att_demo');
    expect(image.style.aspectRatio).toBe('3 / 4'); expect(image.style.objectFit).toBe('contain');
    expect(image.style.objectPosition).toBe('50% 25%'); expect(image.style.borderRadius).toBe('20px');
    image.click(); expect(root.querySelector('dialog img')!.getAttribute('src')).toBe(image.getAttribute('src'));
    root.querySelector('dialog button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(root.querySelector('dialog')).toBeNull();
    view.update(media('image', 'javascript:alert(1)')); await flush();
    expect(root.querySelector('img')).toBe(image); expect(image.hasAttribute('src')).toBe(false);
    expect(root.textContent).toContain('媒体资源暂时无法显示'); expect(report).toHaveBeenCalled();
  });

  it('preserves a player through repeated and append-only patches and releases it on removal', async () => {
    start();
    const player = media('audio', 'attachment://att_sound');
    view.update({ t: 'column', c: [player] }); await flush();
    const audio = root.querySelector('audio')!; audio.currentTime = 17;
    const set = vi.spyOn(audio, 'setAttribute');
    view.update({ t: 'column', c: [player, { t: 'text', c: [{ t: '#text', v: 'More text' }] }] }); await flush();
    expect(root.querySelector('audio')).toBe(audio); expect(audio.currentTime).toBe(17);
    expect(set.mock.calls.filter(([name]) => name === 'src')).toEqual([]);
    expect(audio.controls).toBe(true); expect(audio.autoplay).toBe(false); expect(audio.preload).toBe('metadata');
    view.update({ t: 'column', c: [] });
    expect(audio.pause).toHaveBeenCalledTimes(1); expect(audio.load).toHaveBeenCalledTimes(1);
    expect(audio.hasAttribute('src')).toBe(false);
  });

  it('resolves video and poster independently and supports host preview overrides', async () => {
    const preview = vi.fn(), release = vi.fn();
    start({ resolveAsset: (ref, context) => ({ url: `https://media.test/${ref}`, mimeType: `${context.kind}/test`, previewUrl: 'https://media.test/large', release }), onAssetPreview: preview });
    view.update(media('video', 'movie', { poster: 'cover', aspectRatio: '16/9' })); await flush();
    const video = root.querySelector('video')!;
    expect(video.src).toBe('https://media.test/movie'); expect(video.poster).toBe('https://media.test/cover'); expect(video.playsInline).toBe(true);
    view.update(media('image', 'photo', { alt: 'Photo' })); await flush();
    expect(release).toHaveBeenCalledTimes(2);
    root.querySelector('img')!.click(); expect(preview).toHaveBeenCalledWith(expect.objectContaining({ reference: 'photo', alt: 'Photo' }));
    expect(root.querySelector('dialog')).toBeNull();
  });

  it('aborts stale and destroyed loads and releases their late results without changing the current image', async () => {
    const pending: { ref: string; signal: AbortSignal; resolve: (asset: ResolvedAsset) => void }[] = [];
    const release = vi.fn();
    start({ resolveAsset: (ref, { signal }) => new Promise(resolve => pending.push({ ref, signal, resolve })) });
    view.update(media('image', 'first')); view.update(media('image', 'second'));
    expect(pending[0].signal.aborted).toBe(true);
    pending[1].resolve({ url: 'https://media.test/second', release }); await flush();
    pending[0].resolve({ url: 'https://media.test/first', release }); await flush();
    expect(root.querySelector('img')!.src).toBe('https://media.test/second'); expect(release).toHaveBeenCalledTimes(1);
    view.update(media('image', 'third')); view.destroy();
    expect(pending[2].signal.aborted).toBe(true);
    pending[2].resolve({ url: 'https://media.test/third', release }); await flush();
    expect(root.children).toHaveLength(0); expect(release).toHaveBeenCalledTimes(3);
  });

  it('rejects a host resource with the wrong MIME and cleans it up', async () => {
    const release = vi.fn(); const report = start({ resolveAsset: () => ({ url: 'https://media.test/a', mimeType: 'text/html', release }) });
    view.update(media('video', 'bad')); await flush();
    expect(root.querySelector('video')!.hasAttribute('src')).toBe(false);
    expect(release).toHaveBeenCalledOnce(); expect(report).toHaveBeenCalledWith('asset-error', expect.any(Error));
  });

  it('reports a failing host release without interrupting disposal or releasing twice', async () => {
    const release = vi.fn(() => { throw new Error('Host cleanup failed'); });
    const report = start({ resolveAsset: () => ({ url: 'https://media.test/a', release }) });
    view.update(media('image', 'image')); await flush();
    expect(() => view.destroy()).not.toThrow(); view.destroy();
    expect(release).toHaveBeenCalledOnce(); expect(report).toHaveBeenCalledWith('asset-error', expect.any(Error));
  });
});
