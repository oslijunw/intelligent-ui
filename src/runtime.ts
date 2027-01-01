import { Timeline } from './timeline';
import { createMessageCompiler } from './compiler';
import type { Compilation } from './compiler';
import { createSandbox } from './sandbox';
import { createView } from './catalog';
import { applyPolicy } from './policy';
import type { Options, Tree, UIAction } from './policy';
import { renderMarkdownWithMath } from './math';
import { loading, renderMarkdown, safeUrl } from './markdown';
import { MotionController } from './motion';
import type { AppBlockSource } from './appblocks';
import { DiagnosticReporter } from './diagnostics';
import type { DiagnosticContext } from './diagnostics';

export interface Message {
  messageId: string;
  text: string;
  streaming?: boolean;
  /** DIL is the explicit default protocol, not inferred from text prefixes. */
  format?: 'dil' | 'markdown';
}

export class MessageRuntime {
  private current?: Message;
  private compiled?: Compilation;
  private compiler = createMessageCompiler();
  private sandbox?: ReturnType<typeof createSandbox>;
  private view?: ReturnType<typeof createView>;
  private motion?: MotionController;
  private timeline?: Timeline;
  private staticCleanup?: () => void;
  private runnerCreated = false;
  private revision = 0;
  private tree: Tree | null = null;
  private state: Record<string, unknown> = {};
  private initialStateConsumed = false;
  private appBlockSources = new Map<string, AppBlockSource>();
  private lifetime = new AbortController();
  private pendingEdits: Array<(() => void) | undefined> = [];
  private retainedAfterError = false;
  private destroyed = false;
  private sourceVersion = 0;
  private compiledDiagnosticKey = '';
  private paintedContext?: DiagnosticContext;
  private diagnostics = new DiagnosticReporter(() => this.options);

  constructor(private container: HTMLElement, private options: Options, private sandboxContainer: HTMLElement,
    private reveal: () => void = () => {}, private preserving = false) {}

  private didPaint() {
    this.preserving = false;
    this.reveal();
  }

  private reset() {
    this.staticCleanup?.(); this.staticCleanup = undefined;
    this.diagnostics.reset();
    this.compiledDiagnosticKey = ''; this.paintedContext = undefined;
    this.revision++;
    this.lifetime.abort(); this.lifetime = new AbortController();
    this.sandbox?.dispose(); this.sandbox = undefined;
    this.motion?.destroy(); this.motion = undefined;
    this.view?.destroy(); this.view = undefined;
    this.timeline = undefined;
    this.tree = null; this.state = {}; this.runnerCreated = false; this.pendingEdits.length = 0;
    this.retainedAfterError = false;
    this.appBlockSources.clear();
    this.compiled = undefined;
    this.compiler = createMessageCompiler();
    this.container.replaceChildren();
  }

  configure(options: Options) {
    const changedComponentNames = this.options.renderers !== options.renderers;
    const changedMode = (this.options.mode ?? 'rich') !== (options.mode ?? 'rich');
    const changedStrategy = this.options.renderStrategy !== options.renderStrategy;
    const changedRenderers = this.options.renderers !== options.renderers || this.options.markdownRenderer !== options.markdownRenderer
      || this.options.resolveAsset !== options.resolveAsset || this.options.onAssetPreview !== options.onAssetPreview || this.options.apps !== options.apps || this.options.appBlocks !== options.appBlocks;
    const changedMarkdownMode = Boolean(this.options.markdownRenderer) !== Boolean(options.markdownRenderer);
    const changedSvgFences = Boolean(this.options.renderSvgFences) !== Boolean(options.renderSvgFences);
    const changedPolicy = this.options.componentPolicy !== options.componentPolicy;
    const changedMotion = this.options.motion !== options.motion;
    const changedDiagnostics = this.options.onDiagnostic !== options.onDiagnostic || this.options.diagnostics?.streaming !== options.diagnostics?.streaming;
    if (changedDiagnostics) this.diagnostics.reset();
    this.options = options;
    if (changedMode || changedStrategy) {
      this.reset(); if (this.current) this.update(this.current);
    } else {
      if (changedMotion) this.motion?.configure(options.motion);
      if (changedRenderers) { this.view?.destroy(); this.view = undefined; }
      if ((changedMarkdownMode || changedSvgFences || changedComponentNames || (changedPolicy && this.compiled?.staticMarkdown !== undefined) || (changedRenderers && this.compiled?.staticMarkdown !== undefined)) && this.current) this.update(this.current);
      else if ((changedRenderers || changedPolicy) && this.tree) this.paint();
      if (changedDiagnostics && this.compiled) {
        this.compiledDiagnosticKey = '';
        this.reportCompilation();
        if (this.sandbox?.connected) this.sandbox.setDiagnostics(this.workerDiagnostics());
      }
    }
  }

  update(message: Message) {
    if (this.destroyed) throw new Error('Intelligent UI instance was destroyed');
    if (!message.messageId || typeof message.messageId !== 'string') throw new TypeError('A messageId is required');
    if (message.format && !['dil', 'markdown'].includes(message.format)) throw new TypeError('Unsupported message format');
    const changedSource = this.current?.messageId !== message.messageId || this.current?.format !== message.format || this.current?.text !== message.text;
    if (this.current?.streaming && !message.streaming) this.diagnostics.reset();
    else if (changedSource || this.current?.streaming !== message.streaming) this.diagnostics.flush();
    if (this.current?.messageId !== message.messageId || this.current?.format !== message.format) {
      this.reset();
      if (!this.initialStateConsumed) {
        this.state = structuredClone(this.options.initialState ?? {});
        this.initialStateConsumed = true;
      }
    }
    if (changedSource) this.sourceVersion++;
    if (this.current?.text !== message.text) this.motion?.cancelGeneration();
    if (changedSource || message.streaming) this.timeline?.setReady(false);
    this.current = { ...message };
    if (message.format === 'markdown') { this.renderStatic(message.text); return; }
    try {
      const canUseStatic = !this.sandbox && (this.options.mode ?? 'rich') === 'rich'
        && !this.options.renderers && !this.options.componentPolicy;
      this.compiled = this.compiler.compile(message.text, { preserveMarkdown: Boolean(this.options.markdownRenderer), streaming: Boolean(message.streaming),
        componentNames: Object.keys(this.options.renderers ?? {}), renderSvgFences: this.options.renderSvgFences,
        skipStaticProgram: canUseStatic && !this.tree, staticLayout: canUseStatic });
      for (const block of this.compiled.appBlocks) {
        const previous = this.appBlockSources.get(block.ref);
        if (block.complete && previous?.complete && previous.html !== block.html) throw new Error('AppBlock source reference collision');
        this.appBlockSources.set(block.ref, !block.complete && !message.streaming
          ? { ...block, complete: true, error: 'AppBlock 未完成' } : block);
      }
      // Bound retained completed revisions, while the current message remains capped at 128 KiB.
      while (this.appBlockSources.size > 64) this.appBlockSources.delete(this.appBlockSources.keys().next().value!);
    }
    catch (error) { this.report('compile-error', String(error)); this.recover(this.context()); return; }
    this.reportCompilation();
    const mode = this.options.mode ?? 'rich';
    if (mode === 'fallback' || mode === 'hidden') {
      this.diagnostics.emit({ phase: 'render', level: 'info', code: 'display_mode', action: mode }, this.context());
      this.renderStatic(mode === 'fallback' ? this.compiled.fallbackMarkdown : this.compiled.proseMarkdown); return;
    }
    if (this.compiled.diagnostics.some(issue => issue.code === 'invalid_program')) {
      // The compiler also returns a text-only program for standalone callers.
      // Sending that to the live runner would replace its working event table.
      this.recover(this.context());
      this.compiled = undefined;
      return;
    }
    if (!message.text.trim()) {
      this.container.replaceChildren();
      return;
    }
    if (this.options.renderStrategy === 'complete' && message.streaming) { loading(this.container); return; }
    // Once interactive rendering starts, retain its runner and keyed state even
    // if a later revision temporarily consists only of prose.
    if (this.compiled.deferred) return;
    if (this.compiled.staticTree && !this.sandbox) {
      this.tree = this.compiled.staticTree;
      this.paintedContext = this.context();
      this.paint();
      return;
    }
    if (this.compiled.staticMarkdown !== undefined && !this.sandbox && !this.tree) {
      this.renderStatic(this.compiled.staticMarkdown);
      this.container.setAttribute('aria-busy', String(Boolean(message.streaming)));
      return;
    }
    if (!this.tree && !this.preserving && !this.container.hasChildNodes()) loading(this.container);
    const revision = this.revision;
    if (!this.sandbox) {
      const sandbox = this.sandbox = createSandbox({
        onSnapshot: (snapshot: any) => {
          if (revision !== this.revision || this.destroyed) return;
          const context = this.context(snapshot.diagnostics);
          if (context.sourceVersion < this.sourceVersion && snapshot.reason !== 'event') return;
          if (snapshot.reason === 'event') this.pendingEdits.shift();
          if (snapshot.error || !snapshot.tree) this.timeline?.fail();
          if (snapshot.error) {
            this.report('render-error', snapshot.error.message, undefined, context);
            this.recover(context);
            return;
          }
          if (!snapshot.tree) {
            if (this.current?.streaming) { if (!this.tree && !this.preserving && !this.container.hasChildNodes()) loading(this.container); return; }
            if (!this.tree && this.current?.text.trim()) this.errorPlaceholder();
            return;
          }
          this.tree = snapshot.tree;
          this.paintedContext = context;
          this.paint(snapshot.reason === 'timeline');
          if (snapshot.reason === 'timeline') this.timeline?.painted();
          if (this.paintedContext.sourceVersion === this.sourceVersion && !this.paintedContext.streaming && !this.current?.streaming) {
            this.timeline?.setReady(true);
          }
        },
        onStateChange: (state: Record<string, unknown>) => {
          if (revision !== this.revision || this.destroyed) return;
          this.state = { ...this.state, ...state };
          this.options.onStateChange?.({ messageId: this.current!.messageId, state: structuredClone(this.state), signal: this.lifetime.signal });
        },
        onAction: (action: UIAction, state: Record<string, unknown>) => {
          if (revision === this.revision && this.pendingEdits.length && !this.destroyed) void this.dispatch(action, state);
        },
        onFailure: (error: any, stage?: string, context?: Partial<DiagnosticContext>) => {
          if (revision !== this.revision || this.destroyed) return;
          const failed = this.context(context);
          const restore = stage === 'event' ? this.pendingEdits.shift() : undefined;
          if (stage === 'timeout' || stage === 'quarantine') this.pendingEdits.length = 0;
          if (failed.sourceVersion < this.sourceVersion) {
            this.diagnostics.error('sandbox-error', failed, stage);
            return;
          }
          if (stage === 'event') {
            // Restore controlled input values without stopping an unrelated
            // animation or remounting the last successful component tree.
            restore?.();
            if (this.tree && this.view) this.paint(true);
            this.report('sandbox-error', String(error?.message ?? error), stage, failed);
            this.recover(failed);
            return;
          }
          this.timeline?.fail(stage === 'timeout');
          this.report('sandbox-error', String(error?.message ?? error), stage, failed);
          this.recover(failed);
        },
        onProtocol: (entry: unknown) => {
          if (revision === this.revision && !this.destroyed) this.diagnostics.protocol(entry, this.context());
        },
      }, this.sandboxContainer);
      sandbox.connect().then(() => {
        if (revision !== this.revision || this.destroyed) return;
        this.pushProgram();
      }).catch(error => {
        if (revision !== this.revision || this.destroyed) return;
        this.report('sandbox-unavailable', String(error));
        this.recover(this.context());
      });
    } else if (this.sandbox.connected) this.pushProgram();
  }

  private pushProgram() {
    if (!this.compiled || !this.sandbox) return;
    const payload = { compiledDil: this.compiled.code, constants: this.compiled.constants, appData: this.compiled.appData,
      diagnostics: this.workerDiagnostics() };
    if (!this.runnerCreated) { this.runnerCreated = true; this.sandbox.createRunner(this.current!.messageId, { ...payload, initialState: this.state }); }
    else this.sandbox.setCompiledDil(payload);
  }

  private paint(playback = false) {
    if (!this.view) {
      // Fallback nodes are not owned by the component patcher. Remove them once
      // on recovery; later snapshots must preserve live controls and focus.
      this.staticCleanup?.(); this.staticCleanup = undefined;
      this.container.replaceChildren();
    }
    this.container.querySelector('[data-iui-loading]')?.remove();
    if (!this.motion) this.motion = new MotionController(this.container, this.options.motion, message => this.report('motion-error', message));
    this.timeline ??= new Timeline(this.container, seconds => this.sandbox?.timelineFrame(seconds));
    if (!this.view) this.view = createView(this.container, this.options, (fn, args, info) => {
      this.motion?.interact();
      this.pendingEdits.push(info?.restore);
      this.sandbox?.trigger(fn, args);
    }, this.motion.lifecycle, error => this.report('markdown-render-error', String(error)), (code, error) => this.report(code, String(error)), {
      getSource: ref => this.appBlockSources.get(ref),
      onContinue: (block, request) => {
        const state = { ...this.state, _appBlocks: { [block.id]: request.state } };
        return this.dispatch({ type: 'continue_conversation', params: { text: request.text }, state,
          messageId: this.current!.messageId, signal: request.signal }, state, request.signal);
      },
    }, this.timeline, stage => this.diagnostics.component(stage, this.paintedContext ?? this.context()));
    if (!playback) this.motion.beforeUpdate();
    this.view.update(applyPolicy(this.tree, this.options, 0, { value: 0 }, event => this.diagnostics.emit(event, this.paintedContext ?? this.context())));
    this.didPaint();
    if (!playback && this.retainedAfterError && this.paintedContext?.sourceVersion === this.sourceVersion) {
      this.retainedAfterError = false;
      this.diagnostics.emit({ phase: 'render', level: 'info', code: 'render_recovered', action: 'recovered' }, this.paintedContext);
    }
    if (!playback) this.motion.afterUpdate({ streaming: Boolean(this.current?.streaming), complete: this.options.renderStrategy === 'complete' });
    this.container.setAttribute('aria-busy', String(Boolean(this.current?.streaming)));
  }

  private recover(context: DiagnosticContext) {
    this.retainedAfterError = true;
    this.container.setAttribute('aria-busy', String(Boolean(this.current?.streaming)));
    // Static Markdown may have painted without returning a cleanup callback.
    if (this.tree || this.preserving || (this.container.hasChildNodes() && !this.container.querySelector('[data-iui-loading]'))) {
      this.diagnostics.emit({ phase: 'render', level: 'warn', code: 'render_recovery', action: 'retained' }, context);
      return;
    }
    this.errorPlaceholder();
  }

  private errorPlaceholder() {
    this.diagnostics.emit({ phase: 'render', level: 'warn', code: 'render_recovery', action: this.compiled?.fallbackMarkdown ? 'fallback' : 'placeholder' }, this.context());
    this.container.querySelector('[data-iui-loading]')?.remove();
    if (this.compiled?.fallbackMarkdown) this.renderStatic(this.compiled.fallbackMarkdown);
    else { const node = this.container.ownerDocument.createElement('p'); node.textContent = '交互内容暂时无法显示'; node.setAttribute('role', 'status'); this.container.replaceChildren(node); }
  }

  private renderStatic(source: string) {
    this.staticCleanup?.(); this.staticCleanup = undefined;
    try {
      if (this.options.markdownRenderer) {
        const cleanup = renderMarkdownWithMath(this.container, source, this.options.markdownRenderer);
        if (typeof cleanup === 'function') this.staticCleanup = cleanup;
      } else renderMarkdown(this.container, source);
    } catch (error) { renderMarkdown(this.container, source); this.report('markdown-render-error', String(error)); }
    this.didPaint();
  }

  private workerDiagnostics() {
    return { enabled: Boolean(this.options.onDiagnostic) && (!this.current?.streaming || this.options.diagnostics?.streaming === true),
      sourceVersion: this.sourceVersion, streaming: Boolean(this.current?.streaming) };
  }

  private context(value?: Partial<DiagnosticContext>): DiagnosticContext {
    const version = value?.sourceVersion;
    return { messageId: this.current?.messageId ?? '',
      sourceVersion: typeof version === 'number' && Number.isSafeInteger(version) && version > 0 ? version : this.sourceVersion,
      streaming: typeof value?.streaming === 'boolean' ? value.streaming : Boolean(this.current?.streaming) };
  }

  private reportCompilation() {
    if (!this.compiled || !this.options.onDiagnostic) return;
    const key = `${this.sourceVersion}:${Boolean(this.current?.streaming)}`;
    if (key === this.compiledDiagnosticKey) return;
    this.compiledDiagnosticKey = key;
    this.diagnostics.compilation(this.compiled.diagnostics, this.context());
  }

  private report(code: string, message: string, stage?: string, context = this.context()) {
    this.diagnostics.error(code, context, stage);
    this.options.onError?.({ code, message, messageId: this.current?.messageId ?? '' });
  }

  private async dispatch(action: UIAction, state: Record<string, unknown>, signal = this.lifetime.signal) {
    if (signal.aborted || this.destroyed) return;
    if (!['copy', 'open_url', 'continue_conversation'].includes(action?.type)) return;
    if (action.type === 'open_url' && !safeUrl(String(action.params?.url ?? ''))) {
      // Model-authored local navigation must reach the host just like absolute URLs.
      // Resolve against the document location, not a potentially unrelated <base>.
      try {
        const raw = String(action.params?.url ?? '').trim();
        const base = new URL(this.container.ownerDocument.location.href);
        const target = new URL(raw, base);
        if (!raw || !['http:', 'https:'].includes(base.protocol) || target.origin !== base.origin || !safeUrl(target.href)) throw new Error('Unsupported URL');
        action = { ...action, params: { ...action.params, url: target.href } };
      } catch { this.report('invalid-action-url', 'Unsupported URL'); return; }
    }
    try {
      if (this.options.onAction) await this.options.onAction({ ...action, state: { ...state }, messageId: this.current!.messageId, signal });
      else if (action.type === 'copy') await navigator.clipboard.writeText(String(action.params.text));
    } catch (error) { if (!signal.aborted) this.report('action-failed', String(error)); }
  }

  getState() { return structuredClone(this.state); }
  destroy() { if (this.destroyed) return; this.reset(); this.diagnostics.destroy(); this.lifetime.abort(); this.destroyed = true; this.current = undefined; }
}
