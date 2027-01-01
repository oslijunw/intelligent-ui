/* eslint-disable */
/**
 * DIL sandbox worker.
 *
 * This file is NOT imported as a module. The server inlines its text into
 * /sandbox/runner.html, which turns it into a `blob:` URL and spawns it as a Worker
 * (with a `data:` URL fallback). That is why it is written as a plain, dependency-free
 * script that talks over `self.onmessage` — and it is also why the runner's CSP needs
 * `worker-src blob: data:` and `script-src 'unsafe-eval'`.
 *
 * What lives here:
 *   • a tiny React-like runtime (useState / useRef / useMemo / useEffect)
 *   • `DIL.*` — the API surface the compiled code is allowed to call
 *   • `eval` of the compiled program, and serialization of the resulting element tree
 *
 * What deliberately does NOT live here: any DOM. The worker's output is a plain
 * JSON-serializable tree; the host turns it into DOM. Model code can therefore never
 * touch the page, only describe it.
 */
(function () {
  'use strict';

  var PROTOCOL_VERSION = 1;
  // Only this closure may evaluate programs or send lifecycle messages.
  var NativeFunction = Function;
  var workerPost = self.postMessage.bind(self);

  // ---------------------------------------------------------------------------
  // runtime
  // ---------------------------------------------------------------------------

  function createRuntime(emitDiagnostic, initialState, onStateChange) {
    var stateSlots = new Map(); // semantic key -> current value
    // A saved view state (from a previous session's `/dil/view_state`) seeds keyed
    // slots before the first render, so a reload lands where the user left off.
    // Only keyed state can be restored — positional slots have no stable address.
    var seeded = initialState && typeof initialState === 'object' ? initialState : {};
    var stateOrder = []; // for reporting / debugging
    var fnTable = new Map();
    var fnSeq = 0;
    var version = 0;
    var program = null; // compiled JS
    var factorySource = null, programFactory = null, programCompilations = 0;
    var regions = new Map(), regionBytes = 0, regionHits = 0, regionEvaluations = 0, evaluationFailures = 0;
    var setterKeys = new WeakMap();
    var constants = {};
    var appData = {};
    var diagnosticContext = { enabled: false, sourceVersion: 0, streaming: false };
    var diagnosticCounts = new Map();
    var diagnosticSent = new Map();
    var diagnosticMessages = 0;
    var diagnosticLimited = false;
    var diagnosticOverflow = 0;
    var evaluationFailed = false;
    var hooks = null;

    // Fixed, bounded records only. Never serialize an exception, expression or state.
    function reportEvaluation(site) {
      evaluationFailures++;
      if (hooks && site && site.boundary === 'statement') hooks.bindingFailed = true;
      if (!diagnosticContext.enabled) return;
      var boundary = site && ['expression', 'element', 'statement', 'condition', 'iteration', 'memo', 'attribute'].includes(site.boundary) ? site.boundary : 'expression';
      var location = site && Number.isSafeInteger(site.line) && site.line > 0 && Number.isSafeInteger(site.column) && site.column > 0
        ? { line: site.line, column: site.column } : undefined;
      var key = JSON.stringify([boundary, location]);
      var entry = diagnosticCounts.get(key);
      if (!entry) {
        if (diagnosticCounts.size >= 64) { diagnosticOverflow++; return; }
        entry = { boundary: boundary, location: location, count: 0 };
        diagnosticCounts.set(key, entry);
      }
      entry.count = Math.min(Number.MAX_SAFE_INTEGER, entry.count + 1);
    }

    function configureDiagnostics(nextDiagnostics) {
      var nextContext = nextDiagnostics && Number.isSafeInteger(nextDiagnostics.sourceVersion) && nextDiagnostics.sourceVersion > 0
        ? { enabled: nextDiagnostics.enabled === true, sourceVersion: nextDiagnostics.sourceVersion, streaming: nextDiagnostics.streaming === true }
        : { enabled: false, sourceVersion: 0, streaming: false };
      if (JSON.stringify(nextContext) !== JSON.stringify(diagnosticContext)) {
        flushEvaluation(true);
        diagnosticCounts.clear(); diagnosticSent.clear(); diagnosticMessages = 0; diagnosticLimited = false; diagnosticOverflow = 0;
        evaluationFailed = false;
      }
      diagnosticContext = nextContext;
    }

    function flushEvaluation(force) {
      if (!diagnosticContext.enabled) return;
      diagnosticCounts.forEach(function (entry, key) {
        var sent = diagnosticSent.get(key) || 0;
        if (entry.count <= sent) return;
        if (diagnosticMessages >= 128) { diagnosticOverflow++; return; }
        // Aggregate loops within a pass, then exponentially throttle repeated passes.
        if (!force && sent && entry.count < sent * 2) return;
        emitDiagnostic('evaluate', 'fallback', { sourceVersion: diagnosticContext.sourceVersion, streaming: diagnosticContext.streaming,
          boundary: entry.boundary, location: entry.location, count: entry.count - sent });
        diagnosticSent.set(key, entry.count); diagnosticMessages++;
      });
      if (diagnosticOverflow && !diagnosticLimited) {
        diagnosticLimited = true;
        emitDiagnostic('evaluate', 'limited', { sourceVersion: diagnosticContext.sourceVersion, streaming: diagnosticContext.streaming, count: diagnosticOverflow });
      }
    }
    var root = null;
    var lastGoodTree = null;
    var scheduled = false;
    var renderCount = 0;

    var FRAGMENT = { __dilFragment: true };
    var stateDirty = false;

    /** After a render, report keyed state once if anything keyed changed. */
    var stateReported = false;
    var handlingEvent = false;
    var eventActions = null;
    var timelineSeconds = 0, renderingFrame = false;
    function flushStateChange() {
      if (!stateDirty || !onStateChange) return;
      stateDirty = false;
      onStateChange(api.stateSnapshot(), stateReported ? 'event' : 'initial');
      stateReported = true;
    }

    function scheduleRender(reason) {
      if (scheduled) return;
      scheduled = true;
      Promise.resolve().then(function () {
        scheduled = false;
        try {
          var tree = renderPass();
          lastGoodTree = tree;
          version += 1;
          emitSnapshot({ tree: tree, version: version, reason: reason || 'state' });
          flushStateChange();
        } catch (err) {
          emitSnapshot({ tree: lastGoodTree, version: version, error: describeError(err), reason: 'error' });
        }
      });
    }

    // -- hooks -----------------------------------------------------------------

    function currentKey(opts, index) {
      return opts && typeof opts.key === 'string' ? 'k:' + opts.key : 'i:' + index;
    }

    function useState(initial, opts) {
      var index = hooks.index++;
      var key = currentKey(opts, index);
      if (!stateSlots.has(key)) {
        var plain = key.slice(0, 2) === 'k:' ? key.slice(2) : null;
        var v = plain !== null && Object.prototype.hasOwnProperty.call(seeded, plain)
          ? seeded[plain]
          : typeof initial === 'function' ? initial() : initial;
        stateSlots.set(key, v);
        stateOrder.push(key);
        // A key that appears mid-stream extends the reported state shape.
        if (plain !== null && !renderingFrame) stateDirty = true;
      }
      var setter = function (next) {
        if (renderingFrame) return;
        var prev = stateSlots.get(key);
        var value = typeof next === 'function' ? next(prev) : next;
        if (Object.is(value, prev)) return;
        stateSlots.set(key, value);
        emitDiagnostic && emitDiagnostic('state', 'changed', { key: key });
        if (key.slice(0, 2) === 'k:') stateDirty = true;
        // invoke() renders once after the complete handler. A queued second
        // render would publish partial changes even when the handler throws.
        if (!handlingEvent) scheduleRender('setState');
      };
      setterKeys.set(setter, key);
      return [stateSlots.get(key), setter];
    }

    function useRef(initial) {
      var index = hooks.index++;
      var key = 'r:' + index;
      if (!stateSlots.has(key)) stateSlots.set(key, { current: initial });
      return stateSlots.get(key);
    }

    function useMemo(factory, deps) {
      var index = hooks.index++;
      var key = 'm:' + index;
      var prev = stateSlots.get(key);
      var same = prev && prev.program === programCompilations && Array.isArray(deps) && Array.isArray(prev.deps) && deps.length === prev.deps.length && deps.every(function (d, i) { return Object.is(d, prev.deps[i]); });
      if (same) return prev.value;
      var value = factory();
      stateSlots.set(key, { deps: deps, value: value, program: programCompilations });
      return value;
    }

    function useCallback(fn, deps) {
      return useMemo(function () { return fn; }, deps || []);
    }

    var pendingEffects = [];
    function useEffect(effect, deps) {
      var index = hooks.index++;
      if (renderingFrame) return;
      var key = 'e:' + index;
      var prev = stateSlots.get(key);
      var same = prev && Array.isArray(deps) && Array.isArray(prev.deps) && deps.length === prev.deps.length && deps.every(function (d, i) { return Object.is(d, prev.deps[i]); });
      if (same) return;
      stateSlots.set(key, { deps: deps });
      pendingEffects.push(effect);
    }

    function useConstants() {
      return hooks.constants;
    }

    function useAppData(selector) {
      var data = hooks.appData;
      return typeof selector === 'function' ? selector(data) : data;
    }

    function useNow(intervalMs) {
      // Deliberately inert in the replica: a real clock would make renders
      // non-deterministic during streaming. Exposed so the dialect is complete.
      return hooks.fixedNow;
    }

    var DIL = {
      Fragment: FRAGMENT,
      jsx: function (type, props) {
        var children = [];
        for (var i = 2; i < arguments.length; i++) children.push(arguments[i]);
        return { __dilEl: true, type: type, props: props || {}, children: children };
      },
      render: function (el) {
        root = el;
      },
      useState: useState,
      useRef: useRef,
      useMemo: useMemo,
      useCallback: useCallback,
      useEffect: useEffect,
      useConstants: useConstants,
      useAppData: useAppData,
      useNow: useNow,
      useTimeline: function () { return timelineSeconds; },
    };

    // Compiled programs reference two separate namespaces, mirroring the real
    // artifact: `__dil` is the JSX runtime, `DIL` is the hook/API surface. Keeping
    // them apart means the codegen can emit `__dil.jsx(...)` without granting the
    // generated tree access to `useState`.
    var __dil = {
      Fragment: FRAGMENT,
      jsx: DIL.jsx,
      invalidEvent: Symbol('invalidEvent'),
      compute: function (evaluate, site, kind) {
        var slot = hooks.index;
        try { return evaluate(); }
        catch (err) {
          var memo = kind === 'Memo' || kind === 'Callback' || !kind;
          var key = 'm:' + slot;
          // A bad animation frame must still roll back to the last good time.
          if (renderingFrame && memo && stateSlots.has(key)) throw err;
          // A dependency may have thrown before useMemo reserved its slot.
          // Do not reuse an old result or shift the hooks that follow.
          hooks.index = slot + 1;
          if (memo) stateSlots.delete(key);
          hooks.bindingFailed = true;
          reportEvaluation({ boundary: memo ? 'memo' : 'statement', line: site && site.line, column: site && site.column });
          // Do not initialize a broken binding or publish a fabricated value.
          // A later source revision can initialize this same slot normally.
          return kind === 'State' ? [] : undefined;
        }
      },
      text: function (evaluate, fallback, site) {
        try {
          var value = evaluate();
          if (hooks.bindingFailed && (value === undefined || (typeof value === 'number' && !Number.isFinite(value)))) return '—';
          return value;
        } catch (_) {
          reportEvaluation(site);
          return hooks.bindingFailed ? '—' : fallback;
        }
      },
      rows: function (list) {
        // Array(count) is a common SVG repeater. Native map skips its holes.
        if (Array.isArray(list) && list.length && !(0 in list)) {
          if (list.length > 6000) throw new RangeError('Too many repeated elements');
          return Array.from(list);
        }
        return list;
      },
      memo: function (key, readDependencies, evaluate, setterDependencies) {
        if (hooks.bindingFailed) return evaluate();
        var deps;
        try { deps = readDependencies(); } catch (_) { return evaluate(); }
        // Mutable objects, getters, and unknown function closures cannot be
        // invalidated with Object.is. The compiler's pure subset plus primitive
        // dependencies (or this runtime's own state setters) is the only fast path.
        if (!deps.every(function (value, index) { return value === null || !['object', 'function'].includes(typeof value)
          || (setterDependencies.includes(index) && setterKeys.has(value)); })) return evaluate();
        var previous = regions.get(key);
        var same = previous && deps.length === previous.deps.length && deps.every(function (value, i) {
          var old = previous.deps[i];
          return Object.is(value, old) || (typeof value === 'function' && typeof old === 'function'
            && setterKeys.has(value) && setterKeys.get(value) === setterKeys.get(old));
        });
        if (same) { regions.delete(key); regions.set(key, previous); regionHits++; return previous.tree; }
        regionEvaluations++;
        var before = evaluationFailures, tree = evaluate();
        // Never cache a fallback: a later pass must still retry and diagnose it.
        if (before === evaluationFailures && key.length <= 131072) {
          if (regions.has(key)) { regionBytes -= key.length; regions.delete(key); }
          while (regions.size && (regions.size >= 64 || regionBytes + key.length > 262144)) {
            var oldest = regions.keys().next().value;
            regionBytes -= oldest.length; regions.delete(oldest);
          }
          regions.set(key, { deps: deps, tree: tree });
          regionBytes += key.length;
        } else if (regions.has(key)) { regionBytes -= key.length; regions.delete(key); }
        return tree;
      },
    };

    // -- serialization ---------------------------------------------------------

    function serialize(node, depth) {
      if (depth > 64) return null;
      if (node == null || node === false || node === true) return null;
      var t = typeof node;
      if (t === 'string' || t === 'number') {
        var s = String(node);
        return s === '' ? null : { t: '#text', v: s };
      }
      if (Array.isArray(node)) {
        var arr = [];
        for (var i = 0; i < node.length; i++) {
          var c = serialize(node[i], depth + 1);
          if (c) arr.push(c);
        }
        return arr.length ? { t: '#frag', c: arr } : null;
      }
      if (t !== 'object' || !node.__dilEl) return null;

      var type = node.type;
      if (type === FRAGMENT) {
        var kids = [];
        for (var j = 0; j < node.children.length; j++) {
          var k = serialize(node.children[j], depth + 1);
          if (k) kids.push(k);
        }
        return kids.length ? { t: '#frag', c: kids } : null;
      }
      if (typeof type === 'function') {
        // Locally-defined function components are inlined: the sandbox evaluates them,
        // the host never sees a function.
        return serialize(type(node.props), depth + 1);
      }

      var props = {}, invalidEvent = false;
      var src = node.props || {};
      for (var key in src) {
        if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
        var v = src[key];
        if (/^on[A-Z]/.test(key) && (v === __dil.invalidEvent || (v === undefined && hooks.bindingFailed))) {
          invalidEvent = true;
          continue;
        }
        if (typeof v === 'function') {
          var id = 'fn' + ++fnSeq;
          fnTable.set(id, v);
          props[key] = { __dilFn: id };
        } else if (typeof v === 'symbol' || typeof v === 'undefined') {
          continue;
        } else {
          props[key] = v;
        }
      }

      if (invalidEvent) props.disabled = true;
      var out = [];
      for (var m = 0; m < node.children.length; m++) {
        var child = serialize(node.children[m], depth + 1);
        if (child) out.push(child);
      }
      return { t: String(type), p: props, c: out };
    }

    // -- render pass -----------------------------------------------------------

    function renderPass() {
      if (!program) return null;
      var previousHandlers = fnTable, previousSeq = fnSeq;
      hooks = { index: 0, constants: constants, appData: appData, fixedNow: 0, bindingFailed: false };
      root = null;
      pendingEffects = [];
      fnTable = new Map();
      fnSeq = 0;
      renderCount += 1;

      // The whole program is a single expression + a `render()` call. Evaluating it
      // is the one place untrusted code runs; everything it can reach is the two
      // objects we hand it and nothing else.
      var GenUI = Object.freeze({
        copy: function (text) { hostAction('copy', { text: String(text) }); },
        openUrl: function (url) { hostAction('open_url', { url: String(url) }); },
        issueNewTurn: function (text) { hostAction('continue_conversation', { text: String(text) }); },
      });
      if (factorySource !== program) {
        var nextFactory = new NativeFunction('DIL', '__dil', 'GenUI', '__dilReport', '"use strict";\n' + program);
        programFactory = nextFactory; factorySource = program; programCompilations++;
      }
      var tree, failuresBefore = evaluationFailures;
      try {
        programFactory(DIL, __dil, GenUI, reportEvaluation);
        tree = serialize(root, 0);
        if (diagnosticContext.enabled) {
          if (evaluationFailed && failuresBefore === evaluationFailures && diagnosticMessages < 128) {
            diagnosticMessages++;
            emitDiagnostic('evaluate', 'recovered', { sourceVersion: diagnosticContext.sourceVersion, streaming: diagnosticContext.streaming });
            diagnosticCounts.clear(); diagnosticSent.clear();
          }
          evaluationFailed = failuresBefore !== evaluationFailures;
        }
      } catch (err) {
        // The last painted controls still refer to the previous handler IDs.
        fnTable = previousHandlers;
        fnSeq = previousSeq;
        throw err;
      } finally { flushEvaluation(); }

      if (pendingEffects.length) {
        var effects = pendingEffects;
        var effectContext = diagnosticContext;
        pendingEffects = [];
        Promise.resolve().then(function () {
          for (var i = 0; i < effects.length; i++) {
            try { effects[i](); } catch (err) {
              if (effectContext.enabled && i < 64 && diagnosticMessages < 128) {
                diagnosticMessages++;
                emitDiagnostic('effect', 'threw', { sourceVersion: effectContext.sourceVersion, streaming: effectContext.streaming });
              }
            }
          }
        });
      }
      return tree;
    }

    // -- public API ------------------------------------------------------------

    var api = {
      setProgram: function (nextProgram, nextConstants, nextAppData, keepState, nextDiagnostics) {
        var previous = { program: program, constants: constants, appData: appData, fnTable: fnTable, fnSeq: fnSeq, diagnostics: diagnosticContext };
        configureDiagnostics(nextDiagnostics);
        program = nextProgram;
        constants = nextConstants || {};
        appData = nextAppData || {};
        if (!keepState) {
          // A new artifact may have a different state shape; the real system keeps
          // state and lets the program read whatever it needs. We keep it too, so
          // streaming recompiles don't reset the UI on every chunk.
        }
        var tree;
        try { tree = renderPass(); }
        catch (error) {
          program = previous.program; constants = previous.constants; appData = previous.appData;
          fnTable = previous.fnTable; fnSeq = previous.fnSeq;
          diagnosticContext = previous.diagnostics;
          diagnosticCounts.clear(); diagnosticSent.clear();
          regions.clear(); regionBytes = 0;
          throw error;
        }
        lastGoodTree = tree;
        version += 1;
        // the caller emits the tree snapshot; schedule the state report after it
        if (stateDirty) Promise.resolve().then(flushStateChange);
        return { tree: tree, version: version, renderCount: renderCount };
      },
      // Playback is a render input, never a user event or a keyed state change.
      timelineFrame: function (seconds) {
        var previousTime = timelineSeconds, previousHandlers = fnTable;
        renderingFrame = true;
        timelineSeconds = seconds;
        try {
          lastGoodTree = renderPass();
          version += 1;
          emitSnapshot({ tree: lastGoodTree, version: version, reason: 'timeline' });
        } catch (err) {
          timelineSeconds = previousTime;
          fnTable = previousHandlers;
          throw err;
        } finally { renderingFrame = false; }
      },
      invoke: function (fnId, args) {
        var fn = fnTable.get(fnId);
        if (!fn) return { ok: false, error: 'unknown handler ' + fnId };
        // Setters use immutable replacements. Keep their old slots until the
        // synchronous handler and render have both succeeded. Do not forward
        // host actions before that point: a caller cannot undo them later.
        var before = stateSlots, dirty = stateDirty, length = stateOrder.length;
        var oldTable = fnTable, oldSeq = fnSeq;
        stateSlots = new Map(before);
        eventActions = [];
        try {
          handlingEvent = true;
          try { fn.apply(null, args || []); }
          finally { handlingEvent = false; }
          var tree = renderPass();
          for (var i = 0; i < eventActions.length; i++) dataPort.postMessage(eventActions[i]);
          lastGoodTree = tree;
          version += 1;
          emitSnapshot({ tree: tree, version: version, reason: 'event' });
          flushStateChange();
          return { ok: true };
        } catch (err) {
          stateSlots = before;
          stateOrder.length = length;
          stateDirty = dirty;
          fnTable = oldTable; fnSeq = oldSeq;
          regions.clear(); regionBytes = 0;
          return { ok: false, error: describeError(err) };
        } finally { eventActions = null; }
      },
      snapshot: function () {
        return { tree: lastGoodTree, version: version };
      },
      diagnostics: function () { return { sourceVersion: diagnosticContext.sourceVersion, streaming: diagnosticContext.streaming }; },
      flushDiagnostics: function () { flushEvaluation(true); },
      configureDiagnostics: configureDiagnostics,
      stateSnapshot: function () {
        var out = {};
        stateSlots.forEach(function (v, key) {
          if (key.slice(0, 2) === 'k:') out[key.slice(2)] = safe(v);
        });
        return out;
      },
      stats: function () {
        return { version: version, renderCount: renderCount, handlers: fnTable.size, states: stateOrder.length,
          programCompilations: programCompilations, regionHits: regionHits, regionEvaluations: regionEvaluations };
      },
    };
    return api;

    function safe(v) {
      try {
        return JSON.parse(JSON.stringify(v));
      } catch {
        return null;
      }
    }

    function hostAction(type, params) {
      if (!handlingEvent) return;
      if (JSON.stringify(params).length > 65536) return;
      if (dataPort) eventActions.push({ __dilWorker: true, kind: 'action',
        runnerId: currentRunnerId, action: { type: type, params: params }, state: api.stateSnapshot() });
    }
  }

  function describeError(err) {
    if (!err) return { name: 'Error', message: 'unknown' };
    return {
      name: String((err && err.name) || 'Error'),
      message: String((err && err.message) || err),
      stack: typeof err.stack === 'string' ? err.stack.split('\n').slice(0, 4).join('\n') : undefined,
    };
  }

  // ---------------------------------------------------------------------------
  // worker protocol
  // ---------------------------------------------------------------------------

  var runtime = null;
  var dataPort = null;
  var controlPort = null;
  var currentRunnerId = null;

  // A streaming reply usually appends siblings to a document fragment. Only
  // compare serialized text and primitive props: objects may be mutable, cyclic
  // or carry callbacks. The existing last-good tree doubles as the baseline.
  var patches = false;
  function sameLiteral(a, b, budget) {
    if (--budget.nodes < 0 || a.t !== b.t || a.v !== b.v) return false;
    if (a.t === '#text') return true;
    if (a.c.length !== b.c.length) return false;
    if (a.p || b.p) {
      if (!a.p || !b.p) return false;
      var keys = Object.keys(a.p);
      if (keys.length !== Object.keys(b.p).length) return false;
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i], value = a.p[key];
        if ((value !== null && typeof value === 'object') ||
            !Object.prototype.hasOwnProperty.call(b.p, key) || !Object.is(value, b.p[key])) return false;
      }
    }
    for (var j = 0; j < a.c.length; j++) if (!sameLiteral(a.c[j], b.c[j], budget)) return false;
    return true;
  }

  function streamPatch(previous, next) {
    if (!previous || !previous.tree || !next.tree || previous.tree.t !== '#frag' || next.tree.t !== '#frag'
        || next.version !== previous.version + 1) return null;
    var before = previous.tree.c, after = next.tree.c, limit = Math.min(before.length, after.length);
    if (limit < 4) return null;
    var start = 0, budget = { nodes: 6000 };
    while (start < limit && sameLiteral(before[start], after[start], budget)) start++;
    if (start < 2 || budget.nodes < 0) return null;
    return { base: previous.version, keep: start, tail: after.slice(start) };
  }

  function emitSnapshot(payload) {
    if (!dataPort) return;
    dataPort.postMessage({
      __dilWorker: true,
      kind: 'snapshot',
      runnerId: currentRunnerId,
      tree: payload.patch ? undefined : payload.tree,
      patch: payload.patch || undefined,
      version: payload.version,
      error: payload.error || null,
      reason: payload.reason || null,
      stats: runtime ? runtime.stats() : null,
      diagnostics: runtime ? runtime.diagnostics() : null,
    });
  }

  function emitStateChanged(state, reason) {
    if (!dataPort) return;
    dataPort.postMessage({ __dilWorker: true, kind: 'stateChanged', runnerId: currentRunnerId, scope: 'root', state: state, reason: reason || 'event' });
  }

  function emitDiagnostic(stage, phase, detail) {
    if (!controlPort) return;
    try {
      controlPort.postMessage({ __dilWorker: true, kind: 'diagnostic', stage: stage, phase: phase, detail: detail || null });
    } catch {}
  }

  self.onmessage = function (event) {
    var msg = event.data;
    if (!msg || msg.__dilWorker !== true) return;

    switch (msg.kind) {
      case 'initializeControl': {
        controlPort = event.ports && event.ports[0];
        if (controlPort) {
          controlPort.onmessage = function (e) {
            var m = e.data;
            if (m && m.__dilWorker === true && m.kind === 'healthCheck') {
              controlPort.postMessage({ __dilWorker: true, kind: 'healthy', requestId: m.requestId, stats: runtime ? runtime.stats() : null });
            }
          };
          controlPort.start && controlPort.start();
        }
        emitDiagnostic('worker_module', 'returned', { protocolVersion: PROTOCOL_VERSION });
        break;
      }

      case 'createRunner': {
        if (msg.protocolVersion !== PROTOCOL_VERSION) {
          emitDiagnostic('runner_create', 'rejected', { reason: 'protocol_mismatch', got: msg.protocolVersion });
          return;
        }
        dataPort = event.ports && event.ports[0];
        if (dataPort) {
          dataPort.onmessage = function (e) {
            var m = e.data;
            if (m && m.__dilWorker === true) handleCommand(m);
          };
          dataPort.start && dataPort.start();
        }
        currentRunnerId = msg.runnerId;
        patches = msg.patches === true;
        runtime = createRuntime(emitDiagnostic, msg.initialState, emitStateChanged);
        emitDiagnostic('runner_create', 'begin', { runnerId: msg.runnerId });
        try {
          var r = runtime.setProgram(msg.compiledDil, msg.constants, msg.appData, false, msg.diagnostics);
          dataPort.postMessage({ __dilWorker: true, kind: 'ready', protocolVersion: PROTOCOL_VERSION, runnerId: currentRunnerId, version: r.version, stats: runtime.stats() });
          emitSnapshot({ tree: r.tree, version: r.version, reason: 'initial' });
          // The real client POSTs the full initial state right after the first render
          // (captured record 421: all 15 keys at their initial values). setProgram has
          // already queued that report; it fires once the snapshot above is out.
          emitDiagnostic('worker_ready', 'sent', { runnerId: msg.runnerId });
        } catch (err) {
          dataPort.postMessage({ __dilWorker: true, kind: 'failure', runnerId: currentRunnerId, error: describeError(err), stage: 'evaluate', diagnostics: msg.diagnostics });
        }
        break;
      }

      case 'trigger': {
        if (!runtime) return;
        var res = runtime.invoke(msg.fnId, msg.args);
        if (!res.ok) {
          dataPort && dataPort.postMessage({ __dilWorker: true, kind: 'failure', runnerId: currentRunnerId, error: { name: 'HandlerError', message: res.error }, stage: 'event', diagnostics: runtime.diagnostics() });
        }
        break;
      }

      case 'stateSnapshotRequest': {
        dataPort && dataPort.postMessage({ __dilWorker: true, kind: 'stateSnapshot', runnerId: currentRunnerId, state: runtime ? runtime.stateSnapshot() : {} });
        break;
      }

      case 'dispose': {
        if (runtime) runtime.flushDiagnostics();
        if (dataPort) { dataPort.close && dataPort.close(); dataPort = null; }
        if (controlPort) { controlPort.close && controlPort.close(); controlPort = null; }
        runtime = null;
        currentRunnerId = null;
        self.close && self.close();
        break;
      }
    }
  };

  function handleCommand(msg) {
    if (!runtime) return;
    switch (msg.command) {
      case 'setDiagnostics':
        // A newer program may have failed; changing logging must not relabel the retained one.
        runtime.configureDiagnostics(Object.assign({}, runtime.diagnostics(), { enabled: !!(msg.data && msg.data.enabled) }));
        break;
      case 'timelineFrame':
        if (!Number.isFinite(msg.data) || msg.data < 0) return;
        try { runtime.timelineFrame(msg.data); }
        catch (err) {
          dataPort.postMessage({ __dilWorker: true, kind: 'failure', runnerId: currentRunnerId,
            stage: 'timelineFrame', error: describeError(err), diagnostics: runtime.diagnostics() });
        }
        break;
      case 'resync': {
        var full = runtime.snapshot();
        emitSnapshot({ tree: full.tree, version: full.version, reason: 'resync' });
        break;
      }
      case 'setCompiledDil': {
        var previous = patches ? runtime.snapshot() : null;
        var changed = msg.data.compiledDil !== undefined;
        try {
          var r = runtime.setProgram(msg.data.compiledDil, msg.data.constants, msg.data.appData, true, msg.data.diagnostics);
          dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: true, version: r.version, stats: runtime.stats() });
          if (changed) emitSnapshot({ tree: r.tree, patch: streamPatch(previous, r), version: r.version, reason: 'source' });
        } catch (err) {
          dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: false, error: describeError(err) });
          dataPort.postMessage({ __dilWorker: true, kind: 'failure', runnerId: currentRunnerId, error: describeError(err), stage: 'evaluate', diagnostics: msg.data.diagnostics });
        }
        break;
      }
      case 'setData': {
        try {
          var r2 = runtime.setProgram(msg.data.compiledDil, msg.data.constants, msg.data.appData, true, msg.data.diagnostics);
          dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: true, version: r2.version });
          emitSnapshot({ tree: r2.tree, version: r2.version, reason: 'data' });
        } catch (err) {
          dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: false, error: describeError(err) });
        }
        break;
      }
      case 'snapshot': {
        dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: true, snapshot: runtime.snapshot() });
        break;
      }
      default:
        dataPort.postMessage({ __dilWorker: true, kind: 'response', id: msg.id, ok: false, error: 'unknown command ' + msg.command });
    }
  }

  // tell whoever spawned us that the module evaluated
  // CSP supplies network isolation. Remove IO and dynamic evaluation from the
  // model-visible globals as an additional boundary; the runtime keeps its private
  // NativeFunction reference. Frozen intrinsics prevent poisoning the serializer.
  for (var blocked of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource',
    'Worker', 'SharedWorker', 'BroadcastChannel', 'importScripts', 'indexedDB',
    'caches', 'navigator', 'postMessage', 'setTimeout', 'setInterval', 'eval', 'Function']) {
    try { Object.defineProperty(globalThis, blocked, { value: undefined, writable: false, configurable: false }); } catch {}
  }
  for (var builtin of [Object, Array, String, Number, Boolean, RegExp, Map, Set, Promise, Error]) {
    try { Object.freeze(builtin.prototype); Object.freeze(builtin); } catch {}
  }
  Object.freeze(JSON); Object.freeze(Math);
  try {
    workerPost({ __dilWorker: true, kind: 'ready', protocolVersion: PROTOCOL_VERSION });
  } catch {}
})();
