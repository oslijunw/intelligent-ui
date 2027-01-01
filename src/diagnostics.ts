export type DiagnosticPhase = 'compile' | 'evaluate' | 'sandbox' | 'render' | 'resource';
export type DiagnosticLevel = 'debug' | 'info' | 'warn' | 'error';
export interface DiagnosticContext {
  messageId: string;
  /** Monotonic within one mount; unchanged by a repeated update of the same text. */
  sourceVersion: number;
  streaming: boolean;
}
export interface DiagnosticEvent extends DiagnosticContext {
  phase: DiagnosticPhase;
  level: DiagnosticLevel;
  code: string;
  action: string;
  location?: { line: number; column: number };
  /** A fixed runtime stage or compiler boundary, never a model-authored name. */
  stage?: string;
  /** Cumulative observations of this event in this source version, not a delta. */
  count: number;
  at: number;
}
export interface DiagnosticOptions {
  /** Include provisional compile/evaluation diagnostics at debug level. Default false. */
  streaming?: boolean;
}
export interface DiagnosticSettings {
  onDiagnostic?: (event: DiagnosticEvent) => void | Promise<void>;
  diagnostics?: DiagnosticOptions;
}
export interface DiagnosticInput {
  phase: DiagnosticPhase;
  level: DiagnosticLevel;
  code: string;
  action: string;
  location?: { line: number; column: number };
  stage?: string;
  count?: number;
}

const COMPILE_CODES = new Set([
  'implicit_state', 'stripped_code_fence', 'invalid_statement', 'invalid_expression', 'invalid_program',
  'unterminated_code_fence', 'unterminated_tag', 'unterminated_braced_value', 'unclosed_block',
  'mismatched_tag', 'malformed_terminator', 'empty_app_directive', 'unknown_block', 'malformed_each',
  'mismatched_block_close', 'unclosed_tag', 'malformed_attribute', 'unterminated_string',
  'unterminated_math', 'unterminated_comment', 'invalid_each_binding',
  'missing_attribute_brace',
  'invalid_attribute_element',
  'scoped_hook', 'unsupported_statement_scope', 'invalid_text_attribute',
]);
const ACTIONS = new Set(['declared', 'dropped', 'replaced', 'fallback', 'deferred', 'recovered_parse']);
const BOUNDARIES = new Set(['expression', 'element', 'statement', 'condition', 'iteration', 'memo', 'attribute']);
const FAILURE_STAGES = new Map<string, [DiagnosticPhase, string]>([
  ['evaluate', ['evaluate', 'evaluation_failed']],
  ['event', ['evaluate', 'event_failed']],
  ['timelineFrame', ['evaluate', 'timeline_frame_failed']],
  ['command', ['sandbox', 'worker_command_failed']],
  ['worker_create', ['sandbox', 'sandbox_start_failed']],
  ['timeout', ['sandbox', 'render_timeout']],
  ['quarantine', ['sandbox', 'sandbox_quarantined']],
]);
const MAX_KEYS = 128;
const MAX_DELIVERIES = 256;
const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;

/** No source, error message, stack, state, URL or arbitrary protocol detail is copied here. */
export class DiagnosticReporter {
  private entries = new Map<string, { event: DiagnosticEvent; sent: number }>();
  private deliveries = 0;
  private limited = false;
  private delivering = false;
  private disposed = false;
  constructor(private settings: () => DiagnosticSettings) {}

  emit(input: DiagnosticInput, context: DiagnosticContext) {
    if (this.disposed || this.delivering || !this.settings().onDiagnostic) return;
    if (context.streaming && (input.phase === 'compile' || input.phase === 'evaluate')) {
      if (!this.settings().diagnostics?.streaming) return;
      input = { ...input, level: 'debug' };
    }
    const location = input.location && positive(input.location.line) && positive(input.location.column)
      ? { line: input.location.line, column: input.location.column } : undefined;
    const key = JSON.stringify([context.sourceVersion, context.streaming, input.phase, input.code, input.action, input.stage, location]);
    const count = positive(input.count) ? input.count : 1;
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= MAX_KEYS) { this.limit(context); return; }
      entry = { event: { ...context, phase: input.phase, level: input.level, code: input.code, action: input.action,
        ...(location ? { location } : {}), ...(input.stage ? { stage: input.stage } : {}), count: 0, at: 0 }, sent: 0 };
      this.entries.set(key, entry);
    }
    entry.event.count = Math.min(MAX_COUNT, entry.event.count + count);
    entry.event.at = Date.now();
    // First observation immediately, then exponentially spaced cumulative counts.
    if (!entry.sent || entry.event.count >= entry.sent * 2) this.send(entry, context);
  }

  private deliver(event: DiagnosticEvent) {
    const callback = this.settings().onDiagnostic;
    if (!callback || this.delivering) return;
    this.delivering = true;
    try {
      const result = callback({ ...event, ...(event.location ? { location: { ...event.location } } : {}) });
      if (result && typeof result.then === 'function') void Promise.resolve(result).catch(() => {});
    } catch { /* Diagnostics must never change rendering or recurse into onError. */ }
    finally { this.delivering = false; }
  }

  private send(entry: { event: DiagnosticEvent; sent: number }, context: DiagnosticContext) {
    if (this.deliveries >= MAX_DELIVERIES) { this.limit(context); return; }
    entry.sent = entry.event.count;
    this.deliveries++;
    this.deliver(entry.event);
  }

  private limit(context: DiagnosticContext) {
    if (this.limited) return;
    this.limited = true;
    this.deliver({ ...context, phase: 'render', level: 'warn', code: 'diagnostics_limited', action: 'suppressed', count: 1, at: Date.now() });
  }

  /** Publish remaining cumulative counts before changing source or disposing. */
  flush() {
    if (this.disposed || this.delivering) return;
    for (const entry of this.entries.values()) if (entry.sent && entry.sent !== entry.event.count) this.send(entry, entry.event);
  }

  reset() { this.flush(); this.entries.clear(); this.deliveries = 0; this.limited = false; }
  destroy() { this.reset(); this.disposed = true; }

  compilation(diagnostics: { code: string; action?: string; stage?: string; line: number; column: number }[], context: DiagnosticContext) {
    for (const diagnostic of diagnostics) this.emit({ phase: 'compile', level: 'warn',
      code: COMPILE_CODES.has(diagnostic.code) ? diagnostic.code : 'compiler_diagnostic',
      action: ACTIONS.has(diagnostic.action ?? '') ? diagnostic.action! : 'reported',
      ...(diagnostic.stage && BOUNDARIES.has(diagnostic.stage) ? { stage: diagnostic.stage } : {}),
      location: { line: diagnostic.line, column: diagnostic.column } }, context);
  }

  protocol(entry: any, context: DiagnosticContext) {
    if (entry?.dir === 'frame:diag' && entry.kind === 'evaluate:fallback') {
      const detail = entry.detail;
      if (!detail || !positive(detail.sourceVersion) || typeof detail.streaming !== 'boolean') return;
      const stage = BOUNDARIES.has(detail.boundary) ? detail.boundary : 'expression';
      const code = stage === 'memo' ? 'memo_failed' : stage === 'attribute' ? 'attribute_failed' : 'expression_failed';
      this.emit({ phase: 'evaluate', level: 'warn', code, action: 'fallback', stage,
        location: detail.location, count: detail.count }, { ...context, sourceVersion: detail.sourceVersion, streaming: detail.streaming });
      return;
    }
    if (entry?.dir === 'frame:diag' && entry.kind === 'evaluate:recovered') {
      const detail = entry.detail;
      if (!detail || !positive(detail.sourceVersion) || typeof detail.streaming !== 'boolean') return;
      this.emit({ phase: 'evaluate', level: 'info', code: 'evaluation_recovered', action: 'recovered' },
        { ...context, sourceVersion: detail.sourceVersion, streaming: detail.streaming });
      return;
    }
    if (entry?.dir === 'frame:diag' && entry.kind === 'evaluate:limited') {
      const detail = entry.detail;
      if (!detail || !positive(detail.sourceVersion) || typeof detail.streaming !== 'boolean') return;
      this.emit({ phase: 'evaluate', level: 'warn', code: 'evaluation_diagnostics_limited', action: 'suppressed', count: detail.count },
        { ...context, sourceVersion: detail.sourceVersion, streaming: detail.streaming });
      return;
    }
    // Only fixed protocol events are observable; noisy snapshots/acks/state are not forwarded.
    const events: Record<string, DiagnosticInput> = {
      'frame/ready': { phase: 'sandbox', level: 'info', code: 'sandbox_ready', action: 'ready' },
      'frame/boot_timeout': { phase: 'sandbox', level: 'error', code: 'sandbox_boot_timeout', action: 'failed' },
      'frame/protocol_mismatch': { phase: 'sandbox', level: 'warn', code: 'protocol_mismatch', action: 'ignored' },
      'frame:diag/recovery:decision': { phase: 'sandbox', level: 'warn', code: 'sandbox_recovery', action: 'retry' },
      'frame:diag/worker_create:timeout': { phase: 'sandbox', level: 'warn', code: 'worker_boot_timeout', action: 'failed' },
      'frame:diag/worker_create:threw': { phase: 'sandbox', level: 'warn', code: 'worker_create_failed', action: 'failed' },
      'frame:diag/worker_create:reported_error': { phase: 'sandbox', level: 'warn', code: 'worker_reported_error', action: 'reported' },
      'frame:diag/runner_create:rejected': { phase: 'sandbox', level: 'error', code: 'runner_rejected', action: 'rejected' },
    };
    const event = events[`${entry?.dir}/${entry?.kind}`];
    if (event) this.emit(event, context);
    if (entry?.dir === 'frame:diag' && entry.kind === 'effect:threw') {
      const detail = entry.detail;
      if (!detail || !positive(detail.sourceVersion) || typeof detail.streaming !== 'boolean') return;
      this.emit({ phase: 'evaluate', level: 'error', code: 'effect_failed', action: 'ignored' },
        { ...context, sourceVersion: detail.sourceVersion, streaming: detail.streaming });
    }
  }

  component(stage: string, context: DiagnosticContext) {
    if (!['create', 'update', 'destroy', 'read', 'chart'].includes(stage)) return;
    this.emit({phase: 'render', level: 'warn', code: 'component_failed', stage,
      action: stage === 'destroy' || stage === 'read' ? 'ignored' : 'fallback'}, context);
  }

  error(code: string, context: DiagnosticContext, stage?: string) {
    const failure = code === 'sandbox-error' && stage && FAILURE_STAGES.get(stage);
    if (failure) {
      this.emit({ phase: failure[0], level: 'error', code: failure[1], action: 'reported', stage }, context);
      return;
    }
    const codes: Record<string, DiagnosticPhase> = {
      'compile-error': 'compile', 'render-error': 'evaluate', 'sandbox-error': 'sandbox', 'sandbox-unavailable': 'sandbox',
      'asset-error': 'resource', 'app-error': 'render', 'app-unavailable': 'render', 'appblock-error': 'render',
      'motion-error': 'render', 'markdown-render-error': 'render', 'unsupported-tag': 'render',
      'host-component-unavailable': 'render', 'invalid-action-url': 'render', 'action-failed': 'render',
    };
    this.emit({ phase: codes[code] ?? 'render', level: 'error', code: Object.hasOwn(codes, code) ? code : 'runtime_error',
      action: 'reported' }, context);
  }
}
