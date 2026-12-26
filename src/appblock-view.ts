import { mount } from './sandbox/sandbox';
import type { ContinueRequest } from './sandbox/sandbox';
import type { AppBlockSource } from './appblocks';
import type { ComponentHandle, Options } from './policy';
import type { ComponentError } from './resources';
import { readAppBlockAsset } from './resources';
import { appBlockTheme, watchAppBlockTheme } from './appblock-theme';

export interface AppBlockEnvironment {
  getSource(ref: string): AppBlockSource | undefined;
  onContinue(block: AppBlockSource, request: ContinueRequest): unknown | Promise<unknown>;
}

export function createAppBlockFactory(container: HTMLElement, options: Options, report: ComponentError, environment?: AppBlockEnvironment) {
  let mountedFrames = 0;
  return (initial: Record<string, any>): ComponentHandle => {
    const doc = container.ownerDocument, node = doc.createElement('section'); node.className = 'iui-appblock';
    const status = doc.createElement('p'); status.setAttribute('role', 'status');
    const body = doc.createElement('div'); node.append(status, body);
    let frame: ReturnType<typeof mount> | undefined, stopTheme: (() => void) | undefined, loaded = '', failed = '';
    const clear = () => { stopTheme?.(); stopTheme = undefined; if (frame) { frame.destroy(); mountedFrames--; } frame = undefined; body.replaceChildren(); loaded = ''; };
    const update = (props: Record<string, any>) => {
      const block = environment?.getSource(String(props.ref ?? ''));
      node.setAttribute('aria-label', block?.title ?? String(props.title ?? '交互内容'));
      const settings = typeof options.appBlocks === 'object' ? options.appBlocks : {};
      const failure = options.appBlocks === false ? '交互应用已停用' : !block ? '应用源码不可用'
        : block.order >= (settings.maxBlocks ?? 8) || (!frame && mountedFrames >= (settings.maxBlocks ?? 8)) ? '应用数量超过限制' : block.complete ? block.error : undefined;
      if (failure) {
        clear(); status.hidden = false; status.textContent = failure;
        if (failed !== failure && options.appBlocks !== false) report('appblock-error', new Error(failure));
        failed = failure; return;
      }
      if (!block!.complete) {
        if (frame && (Object.hasOwn(props, 'value') || Object.hasOwn(props, 'data'))) {
          try { frame.updateInput({ data: props.data, value: props.value }); } catch (error) { report('appblock-error', error); }
        }
        status.hidden = false; status.textContent = frame ? '正在更新交互内容…' : '正在生成交互内容…'; return;
      }
      status.hidden = true;
      if (loaded === block!.ref) {
        try { frame!.updateInput({ data: props.data, value: props.value }); }
        catch (error) { report('appblock-error', error); }
        return;
      }
      clear(); failed = ''; loaded = block!.ref;
      try {
        const maxAssetBytes = settings.maxAssetBytes ?? 10485760;
        frame = mount(body, { kind: 'open-intelligent-ui', schemaVersion: 1, title: block!.title,
          html: block!.html, css: '', js: '' }, {
          inlineScripts: true, allowDownloads: settings.allowDownloads === true, theme: appBlockTheme(container), maxAssetBytes,
          input: { data: props.data, value: props.value },
          onChange: value => node.dispatchEvent(new CustomEvent('iui-appblock-change', { detail: value })),
          loadAsset: (reference, kind, signal) => readAppBlockAsset(reference, kind, signal, doc.baseURI, maxAssetBytes, options.resolveAsset),
          onContinue: request => environment!.onContinue(block!, request),
          onError: error => { status.hidden = false; status.textContent = '交互内容发生错误'; report('appblock-error', error); },
        });
        mountedFrames++;
        const current = frame;
        stopTheme = watchAppBlockTheme(container, theme => current.updateTheme(theme));
      } catch (error) { clear(); status.hidden = false; status.textContent = '交互内容暂时无法显示'; report('appblock-error', error); }
    };
    update(initial);
    return { node, childHost: null, update, destroy: clear, events: { 'iui-appblock-change': 'onChange' },
      readValue: event => (event as CustomEvent).detail };
  };
}
