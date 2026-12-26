import type { Resource, FrameInput } from './sandbox';

export interface FrameSettings { inlineScripts: boolean; allowDownloads: boolean; assets: boolean; theme: Record<string, string>; maxAssetBytes: number; input: FrameInput; binding: boolean }

/** Serialized into the iframe. All executable dependencies must remain inside this function. */
export function frameBootstrap(resource: Resource, token: string, settings: FrameSettings) {
  let port: MessagePort | undefined, nextId = 0, disposed = false;
  const pending = new Map<number, { resolve: (value?: any) => void; reject: (error: Error) => void }>();
  const cleanups = new Set<() => void>(), urls = new Set<string>(), contexts = new Set<AudioContext>();
  const subscribers = new Set<(input: FrameInput) => void>();
  const updateRanges = () => {
    if (disposed) return;
    for (const range of document.querySelectorAll<HTMLInputElement>('input[type="range"]:not([data-viz-custom])')) {
      const min = Number(range.min || 0), max = Number(range.max || 100);
      const fraction = max > min ? (range.valueAsNumber - min) / (max - min) : 0;
      const percent = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) * 100 : 0;
      range.style.setProperty('--viz-range-fill', percent + '%');
    }
  };
  let input = settings.input, applying = false;
  const apply = (callback: (input: FrameInput) => void) => {
    applying = true;
    try { callback(JSON.parse(JSON.stringify(input))); } catch (error) { report(error); }
    finally { applying = false; updateRanges(); }
  };
  const timers = new Set<number>(), intervals = new Set<number>(), frames = new Set<number>();
  const nativeTimeout = window.setTimeout.bind(window), nativeClearTimeout = window.clearTimeout.bind(window);
  const nativeInterval = window.setInterval.bind(window), nativeClearInterval = window.clearInterval.bind(window);
  const nativeFrame = window.requestAnimationFrame?.bind(window), nativeCancelFrame = window.cancelAnimationFrame?.bind(window);
  const send = (value: unknown) => { if (!disposed) port?.postMessage(value); };
  const report = (error: unknown) => send({ type: 'error', message: String((error as Error)?.message ?? error).slice(0, 500) });
  const theme = (values: Record<string, string>) => {
    for (const [key, value] of Object.entries(values)) {
      if (/^--viz-[a-z-]+$/.test(key) && typeof value === 'string' && value.length < 500) document.documentElement.style.setProperty(key, value);
    }
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const callback of cleanups) { try { callback(); } catch {} }
    cleanups.clear();
    subscribers.clear();
    for (const context of contexts) { try { void context.close().catch(() => {}); } catch {} }
    contexts.clear();
    for (const id of timers) nativeClearTimeout(id);
    for (const id of intervals) nativeClearInterval(id);
    for (const id of frames) nativeCancelFrame?.(id);
    for (const url of urls) URL.revokeObjectURL(url);
    for (const request of pending.values()) request.reject(new Error('App disposed'));
    pending.clear(); urls.clear(); timers.clear(); intervals.clear(); frames.clear();
    port?.postMessage({ type: 'disposed' }); port?.close();
  };
  window.addEventListener('pagehide', dispose, { once: true });
  window.addEventListener('error', e => report(e.error ?? e.message));
  window.addEventListener('unhandledrejection', e => { if (!disposed) report(e.reason); });
  window.addEventListener('message', function initialize(event: MessageEvent) {
    if (event.source !== parent || event.data?.type !== 'open-intelligent-ui:init' || event.data.token !== token || !event.ports[0] || port) return;
    window.removeEventListener('message', initialize);
    port = event.ports[0];
    port.onmessage = ({ data }) => {
      if (data?.type === 'dispose') { dispose(); return; }
      if (disposed) return;
      if (data?.type === 'theme') { theme(data.value ?? {}); return; }
      if (data?.type === 'input') {
        if (JSON.stringify(data.value) !== JSON.stringify(input)) { input = data.value; for (const callback of subscribers) apply(callback); }
        return;
      }
      if (data?.type !== 'result') return;
      const request = pending.get(data.id); if (!request) return;
      pending.delete(data.id);
      if (!data.ok) { request.reject(new Error(String(data.error ?? 'Host action failed'))); return; }
      if (data.asset) {
        try {
          const { bytes, mimeType } = data.asset;
          if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > settings.maxAssetBytes || !/^(image|audio|video)\/[\w.+-]+$/.test(mimeType)) throw new Error('Invalid media asset');
          const url = URL.createObjectURL(new Blob([bytes], { type: mimeType })); urls.add(url); request.resolve(url);
        } catch (error) { request.reject(error as Error); }
      } else request.resolve();
    };
    port.start();
    const request = (type: string, value: unknown) => {
      if (disposed) return Promise.reject(new Error('App disposed'));
      if (pending.size >= 16) return Promise.reject(new Error('Too many pending host actions'));
      try {
        const serialized = JSON.stringify(value); if (serialized.length > 82000) throw new Error('Host action is too large');
        const payload = JSON.parse(serialized), id = ++nextId;
        return new Promise<any>((resolve, reject) => { pending.set(id, { resolve, reject }); send({ type, id, value: payload }); });
      } catch (error) { return Promise.reject(error); }
    };
    const api = Object.freeze({
      onUpdate(callback: (input: FrameInput) => void) {
        if (typeof callback !== 'function') throw new TypeError('Expected an input handler');
        if (disposed) return () => {};
        subscribers.add(callback); apply(callback);
        return () => subscribers.delete(callback);
      },
      emit(value: unknown): Promise<void> {
        if (disposed) return Promise.reject(new Error('App disposed'));
        try {
          if (applying || JSON.stringify(value) === JSON.stringify(input.value)) return Promise.resolve();
          if (!settings.binding) throw new Error('State binding unavailable');
          if (navigator.userActivation && !navigator.userActivation.isActive) throw new Error('A user interaction is required');
          const serialized = JSON.stringify(value);
          if (typeof serialized !== 'string' || new Blob([serialized]).size > 65536) throw new Error('AppBlock state exceeds 64 KiB');
          return request('change', value);
        } catch (error) { return Promise.reject(error); }
      },
      continueConversation(value: { text: string; state?: Record<string, unknown> }) {
        if (navigator.userActivation && !navigator.userActivation.isActive) return Promise.reject(new Error('A user interaction is required'));
        return request('continue', value);
      },
      resolveAsset(reference: string, kind: 'image' | 'audio' | 'video' = 'image'): Promise<string> {
        if (!settings.assets) return Promise.reject(new Error('Asset bridge unavailable'));
        return request('asset', { reference, kind });
      },
      onDispose(callback: () => void) {
        if (typeof callback !== 'function') throw new TypeError('Expected a cleanup function');
        if (disposed) callback(); else cleanups.add(callback);
        return () => cleanups.delete(callback);
      },
    });
    Object.defineProperty(window, 'OpenIntelligentUI', { value: api, configurable: false, writable: false });
    Object.defineProperty(window, 'AppBlock', { value: api, configurable: false, writable: false });
    // Ordinary app timers and Web Audio contexts share the frame's lifecycle.
    window.setTimeout = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => {
      if (typeof callback !== 'function' || disposed) return 0;
      const id = nativeTimeout(() => { timers.delete(id); if (!disposed) callback(...args); }, delay); timers.add(id); return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = id => { if (typeof id === 'number') timers.delete(id); nativeClearTimeout(id); };
    window.setInterval = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => {
      if (typeof callback !== 'function' || disposed) return 0;
      const id = nativeInterval(() => { if (!disposed) callback(...args); }, delay); intervals.add(id); return id;
    }) as typeof window.setInterval;
    window.clearInterval = id => { if (typeof id === 'number') intervals.delete(id); nativeClearInterval(id); };
    if (nativeFrame) {
      window.requestAnimationFrame = callback => { if (disposed) return 0; const id = nativeFrame(time => { frames.delete(id); if (!disposed) callback(time); }); frames.add(id); return id; };
      window.cancelAnimationFrame = id => { frames.delete(id); nativeCancelFrame?.(id); };
    }
    for (const key of ['AudioContext', 'webkitAudioContext']) {
      const Native = (window as any)[key];
      if (typeof Native === 'function') {
        (window as any)[key] = class extends Native {
          constructor(...args: any[]) { super(...args); contexts.add(this as any); }
        };
      }
    }
    theme(settings.theme);
    for (const event of ['input', 'change', 'click']) {
      document.addEventListener(event, updateRanges);
      cleanups.add(() => document.removeEventListener(event, updateRanges));
    }
    document.addEventListener('click', e => {
      const link = (e.target as Element)?.closest?.('a[href]');
      if (!link) return;
      const blobDownload = settings.allowDownloads && link.hasAttribute('download') && /^blob:/i.test((link.getAttribute('href') ?? '').trim());
      if (!blobDownload) e.preventDefault();
    }, true);
    document.addEventListener('submit', e => e.preventDefault(), true);
    const style = document.createElement('style'); style.textContent = resource.css; document.head.append(style);
    document.body.innerHTML = resource.html;
    const scripts: string[] = [];
    for (const script of document.body.querySelectorAll('script')) {
      if (settings.inlineScripts && !script.src && (!script.type || /^(?:text|application)\/(?:java|ecma)script$/i.test(script.type))) scripts.push(script.textContent ?? '');
      if (script.src) report(new Error('External scripts are unavailable'));
      if (!script.type || !/^(?:application\/json|application\/ld\+json)$/i.test(script.type)) script.remove();
    }
    for (const player of document.querySelectorAll('audio,video')) { player.removeAttribute('autoplay'); (player as HTMLMediaElement).autoplay = false; }
    if (settings.assets) for (const element of document.body.querySelectorAll('img,audio,video')) {
      const kind = element.tagName.toLowerCase() === 'img' ? 'image' : element.tagName.toLowerCase() as 'audio' | 'video';
      for (const attr of ['src', ...(kind === 'video' ? ['poster'] : [])]) {
        const reference = element.getAttribute(attr);
        if (reference && /^(?:attachment:\/\/|\/files\/)/.test(reference)) {
          element.removeAttribute(attr);
          void api.resolveAsset(reference, attr === 'poster' ? 'image' : kind).then(url => { if (!disposed) element.setAttribute(attr, url); }).catch(report);
        }
      }
    }
    for (const code of [...scripts, resource.js]) {
      if (disposed || !code.trim()) continue;
      const script = document.createElement('script'); script.nonce = token; script.textContent = code; document.body.append(script);
    }
    updateRanges();
    let lastHeight = -1;
    const resize = () => {
      if (disposed) return;
      const body = document.body;
      // The root scrollHeight is at least the current iframe viewport height.
      // Feeding it back prevents shrinkage after wrapping or content is removed.
      // Measure the body's natural box and its overflow without resizing/reloading
      // the frame for measurement, which would disturb playback and local state.
      const height = Math.ceil(Math.max(body.getBoundingClientRect().height, body.offsetHeight, body.scrollHeight));
      if (!Number.isFinite(height) || height === lastHeight) return;
      lastHeight = height;
      send({ type: 'resize', height });
    };
    window.addEventListener('resize', resize);
    cleanups.add(() => window.removeEventListener('resize', resize));
    if (typeof ResizeObserver !== 'undefined') { const observer = new ResizeObserver(resize); observer.observe(document.body); cleanups.add(() => observer.disconnect()); }
    else { const id = nativeInterval(resize, 500); intervals.add(id); }
    resize();
  });
}
