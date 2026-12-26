export type AssetKind = 'image' | 'audio' | 'video';
export interface AssetContext { kind: AssetKind; signal: AbortSignal }
export interface ResolvedAsset {
  url: string;
  previewUrl?: string;
  mimeType?: string;
  /** Release a URL or other host-owned resource when no longer used. */
  release?: () => void;
}
export type AssetResolver = (reference: string, context: AssetContext) => ResolvedAsset | Promise<ResolvedAsset>;
export type ComponentError = (code: string, error: unknown) => void;

function safeAssetUrl(value: string, base: string, trusted = false): string {
  if (typeof value !== 'string' || !value || /[\u0000-\u0020\\]/.test(value)) throw new TypeError('Invalid media URL');
  const url = new URL(value, base);
  if ((!['http:', 'https:'].includes(url.protocol) && !(trusted && url.protocol === 'blob:')) || url.username || url.password) {
    throw new TypeError('Unsupported media URL');
  }
  return url.href;
}

/** No network request: ordinary media elements load the resolved URL with normal host credentials. */
export function resolveDefaultAsset(reference: string, base: string): ResolvedAsset {
  const attachment = /^attachment:\/\/(att_[A-Za-z0-9_.-]+)$/.exec(reference);
  const value = attachment ? `/files/${attachment[1]}` : reference;
  if (!/^https?:\/\//i.test(value) && !/^\/files\/att_[A-Za-z0-9_.-]+$/.test(value)) {
    throw new TypeError('Expected an attachment reference or HTTP(S) media URL');
  }
  return { url: safeAssetUrl(value, base) };
}

export async function resolveAsset(reference: string, context: AssetContext, base: string, resolver?: AssetResolver): Promise<ResolvedAsset> {
  if (context.signal.aborted) throw new DOMException('Resource disposed', 'AbortError');
  const asset = resolver ? await resolver(reference, context) : resolveDefaultAsset(reference, base);
  try {
    if (!asset || (asset.release !== undefined && typeof asset.release !== 'function')) throw new TypeError('Invalid resolved asset');
    if (context.signal.aborted) throw new DOMException('Resource disposed', 'AbortError');
    const mime = asset.mimeType?.split(';')[0].trim().toLowerCase();
    if (mime && !mime.startsWith(`${context.kind}/`)) throw new TypeError('Media type does not match component');
    return { ...asset, url: safeAssetUrl(asset.url, base, Boolean(resolver)),
      previewUrl: asset.previewUrl ? safeAssetUrl(asset.previewUrl, base, Boolean(resolver)) : undefined };
  } catch (error) {
    try { asset?.release?.(); } finally { throw error; }
  }
}

/** Authenticated reads are confined to attachment references, never an arbitrary HTTP proxy. */
export async function readAppBlockAsset(reference: string, kind: AssetKind, signal: AbortSignal, base: string, maxBytes: number, resolver?: AssetResolver) {
  if (!/^(?:attachment:\/\/att_[A-Za-z0-9_.-]+|\/files\/att_[A-Za-z0-9_.-]+)$/.test(reference)) throw new TypeError('AppBlock assets must reference attachments');
  const asset = await resolveAsset(reference, { kind, signal }, base, resolver);
  let response: Response | undefined;
  try {
    const url = new URL(asset.url), origin = new URL(base).origin;
    response = await fetch(url.href, { signal, redirect: 'error', credentials: url.origin === origin ? 'same-origin' : 'omit' });
    if (!response.ok) throw new Error(`Unable to load attachment (${response.status})`);
    const mimeType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!mimeType.startsWith(kind + '/') || !/^(image|audio|video)\/[\w.+-]+$/.test(mimeType)) throw new TypeError('Attachment MIME does not match media kind');
    const declared = Number(response.headers.get('content-length'));
    if (declared > maxBytes) throw new RangeError('Attachment exceeds AppBlock byte budget');
    const reader = response.body?.getReader(); if (!reader) throw new Error('Attachment has no content');
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        if (signal.aborted) throw new DOMException('AppBlock disposed', 'AbortError');
        const result = await reader.read(); if (result.done) break;
        size += result.value.byteLength; if (size > maxBytes) throw new RangeError('Attachment exceeds AppBlock byte budget');
        chunks.push(result.value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    if (!size) throw new Error('Attachment is empty');
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { bytes: bytes.buffer, mimeType };
  } finally { await response?.body?.cancel().catch(() => {}); asset.release?.(); }
}

/** Owns one source slot; stale resolutions can never replace the current resource. */
export class AssetSlot {
  private reference?: string;
  private controller?: AbortController;
  private asset?: ResolvedAsset;
  constructor(private kind: AssetKind, private base: string, private resolver?: AssetResolver, private report: (error: unknown) => void = () => {}) {}

  private release(asset?: ResolvedAsset) {
    try { asset?.release?.(); } catch (error) { this.report(error); }
  }

  set(reference: string, accept: (asset?: ResolvedAsset) => void, fail: (error: unknown) => void) {
    if (reference === this.reference) return;
    this.clear(); this.reference = reference; accept();
    if (!reference) return;
    const controller = this.controller = new AbortController();
    void resolveAsset(reference, { kind: this.kind, signal: controller.signal }, this.base, this.resolver).then(asset => {
      if (controller.signal.aborted) { this.release(asset); return; }
      this.asset = asset; accept(asset);
    }).catch(error => { if (!controller.signal.aborted) fail(error); });
  }

  clear() {
    this.controller?.abort(); this.controller = undefined;
    const previous = this.asset; this.asset = undefined; this.reference = undefined;
    this.release(previous);
  }
}
