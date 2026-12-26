import type { ComponentHandle, Options } from './policy';
import { AssetSlot } from './resources';
import type { AssetKind, ComponentError, ResolvedAsset } from './resources';

const radii: Record<string, string> = { none: '0px', sm: '8px', md: '12px', lg: '16px', xl: '20px', '2xl': '24px', full: '999px' };
const length = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? `${value}px`
  : typeof value === 'string' && /^(?:\d+(?:\.\d+)?(?:px|%|rem|em|vh|vw)|auto)$/.test(value) ? value : '';
export function aspectRatio(value: unknown): string {
  const parts = String(value ?? '').split('/').map(x => Number(x.trim()));
  return parts.length <= 2 && parts.every(x => Number.isFinite(x) && x > 0) ? parts.join(' / ') : '';
}

export function createMediaFactory(kind: AssetKind, doc: Document, options: Options, report: ComponentError) {
  return (initial: Record<string, any>): ComponentHandle => {
    const node = doc.createElement('div'); node.className = `iui-media iui-${kind}`;
    const media = doc.createElement(kind === 'image' ? 'img' : kind) as HTMLImageElement | HTMLMediaElement;
    const status = doc.createElement('span'); status.className = 'iui-media-status'; status.setAttribute('role', 'status'); status.hidden = true;
    const sourceLink = doc.createElement('a'); sourceLink.textContent = '查看来源'; sourceLink.hidden = true;
    sourceLink.target = '_blank'; sourceLink.rel = 'noopener noreferrer';
    node.append(media, status);
    const source = new AssetSlot(kind, doc.baseURI, options.resolveAsset, error => report('asset-error', error));
    const poster = new AssetSlot('image', doc.baseURI, options.resolveAsset, error => report('asset-error', error));
    let props = initial, asset: ResolvedAsset | undefined, dialog: HTMLDialogElement | undefined;
    const stop = () => {
      if (kind !== 'image' && media.hasAttribute('src')) { (media as HTMLMediaElement).pause(); media.removeAttribute('src'); (media as HTMLMediaElement).load(); }
      else media.removeAttribute('src');
    };
    const closePreview = () => { dialog?.remove(); dialog = undefined; };
    const fail = (error: unknown) => {
      node.dataset.failed = ''; media.hidden = true; status.hidden = false;
      status.textContent = `${String(props.alt || props.title || '媒体资源')}暂时无法显示`;
      sourceLink.hidden = !sourceLink.hasAttribute('href');
      node.style.aspectRatio = aspectRatio(props.aspectRatio);
      report('asset-error', error);
    };
    const mediaError = () => fail(new Error('Unable to load media resource'));
    const mediaLoaded = () => { delete node.dataset.failed; media.hidden = false; status.hidden = true; sourceLink.hidden = true; node.style.aspectRatio = ''; };
    media.addEventListener('error', mediaError);
    media.addEventListener('load', mediaLoaded); media.addEventListener('loadeddata', mediaLoaded);
    if (kind === 'image') (media as HTMLImageElement).loading = 'lazy';
    else {
      const player = media as HTMLMediaElement;
      player.controls = true; player.preload = 'metadata'; player.autoplay = false;
      if (kind === 'video') (player as HTMLVideoElement).playsInline = true;
    }
    const preview = () => {
      if (kind !== 'image' || !asset || props.preview === false || props.onClick) return;
      if (options.onAssetPreview) {
        try { options.onAssetPreview({ ...asset, reference: String(props.src), alt: String(props.alt ?? '') }); }
        catch (error) { report('asset-error', error); }
        return;
      }
      closePreview(); dialog = doc.createElement('dialog'); dialog.className = 'iui-image-preview';
      const image = doc.createElement('img'); image.src = asset.previewUrl ?? asset.url; image.alt = String(props.alt ?? '');
      const close = doc.createElement('button'); close.type = 'button'; close.textContent = '关闭';
      close.addEventListener('click', closePreview); dialog.addEventListener('close', closePreview);
      dialog.addEventListener('click', event => { if (event.target === dialog) closePreview(); });
      dialog.append(close, image); node.append(dialog);
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    };
    const keydown = (event: Event) => { if (props.preview !== false && !props.onClick && ((event as KeyboardEvent).key === 'Enter' || (event as KeyboardEvent).key === ' ')) { event.preventDefault(); preview(); } };
    if (kind === 'image') { media.addEventListener('click', preview); media.addEventListener('keydown', keydown); }
    const update = (next: Record<string, any>) => {
      props = next;
      let href: string | undefined;
      try { const url = new URL(String(next.sourceHref ?? '')); if (['http:', 'https:'].includes(url.protocol)) href = url.href; } catch { /* No known source page. */ }
      if (href) { sourceLink.href = href; if (sourceLink.parentNode !== node) node.append(sourceLink); }
      else { sourceLink.removeAttribute('href'); sourceLink.remove(); }
      sourceLink.hidden = !node.hasAttribute('data-failed') || !href;
      node.style.width = length(next.width); node.style.minWidth = '0';
      node.style.flex = next.flex === true ? '1 1 0%' : typeof next.flex === 'number' && next.flex > 0 ? `${next.flex} 1 0%` : '0 1 auto';
      node.hidden = Boolean(next.hidden);
      media.style.height = length(next.height);
      media.style.aspectRatio = aspectRatio(next.aspectRatio);
      media.style.objectFit = ['cover', 'contain', 'fill', 'none', 'scale-down'].includes(next.fit) ? next.fit : 'cover';
      media.style.objectPosition = /^(?:(?:left|right|top|bottom|center|\d+(?:\.\d+)?%)\s*){1,2}$/.test(next.objectPosition ?? '') ? next.objectPosition : '';
      media.style.borderRadius = radii[next.radius] ?? '12px';
      media.setAttribute('aria-label', String(next.alt ?? next.title ?? (kind === 'audio' ? '音频' : kind === 'video' ? '视频' : '图片')));
      if (kind === 'image') {
        (media as HTMLImageElement).alt = String(next.alt ?? '');
        const enabled = next.preview !== false && !next.onClick;
        media.tabIndex = enabled ? 0 : -1;
        if (enabled) media.setAttribute('role', 'button'); else media.removeAttribute('role');
      } else (media as HTMLMediaElement).loop = Boolean(next.loop);
      source.set(String(next.src ?? ''), result => {
        closePreview(); asset = result; mediaLoaded();
        if (result) media.setAttribute('src', result.url); else stop();
      }, fail);
      if (kind === 'video') poster.set(String(next.poster ?? ''), result => {
        if (result) media.setAttribute('poster', result.url); else media.removeAttribute('poster');
      }, error => report('asset-error', error));
    };
    update(initial);
    return { node, childHost: null, update, destroy() {
      media.removeEventListener('error', mediaError); media.removeEventListener('click', preview); media.removeEventListener('keydown', keydown);
      media.removeEventListener('load', mediaLoaded); media.removeEventListener('loadeddata', mediaLoaded);
      closePreview(); stop(); source.clear(); poster.clear();
    } };
  };
}
