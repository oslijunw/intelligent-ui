/** Host-owned motion. Model props never choose code, CSS, or animation options. */
export interface GenerationRun {
  finished: PromiseLike<unknown>;
  cancel(): void;
}
export interface MotionOptions {
  enabled?: boolean;
  enter?: 'none' | 'fade' | 'fade-up';
  duration?: number;
  stagger?: number;
  layout?: boolean;
  /** Adapter for transitions.dev generate(element, options), complete mode only. */
  generation?: (element: HTMLElement) => GenerationRun;
}
export type MotionSetting = boolean | MotionOptions;
export interface RenderLifecycle {
  onMount(node: Element, identity: string, tag: string): void;
  onRemove(node: Element): void;
}
interface Region { node: HTMLElement; identity: string }
interface PaintContext { streaming: boolean; complete: boolean }
const REGIONS = new Set(['box', 'column', 'row', 'grid', 'card', 'form', 'table', 'Chart', 'svg']);
const MAX_ANIMATIONS = 24;
const GENERATION_TIMEOUT_MS = 5000;
const EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function validateMotion(setting: MotionSetting | undefined) {
  if (setting === undefined || typeof setting === 'boolean') return;
  if (!setting || typeof setting !== 'object' || Array.isArray(setting)) throw new TypeError('Invalid motion options');
  for (const key of ['enabled', 'layout'] as const) {
    if (setting[key] !== undefined && typeof setting[key] !== 'boolean') throw new TypeError(`motion.${key} must be boolean`);
  }
  if (setting.enter !== undefined && !['none', 'fade', 'fade-up'].includes(setting.enter)) throw new TypeError('Invalid motion.enter');
  for (const [key, min, max] of [['duration', 0, 1000], ['stagger', 0, 200]] as const) {
    const value = setting[key];
    if (value !== undefined && (!Number.isFinite(value) || value < min || value > max)) throw new TypeError(`motion.${key} must be between ${min} and ${max}`);
  }
  if (setting.generation !== undefined && typeof setting.generation !== 'function') throw new TypeError('motion.generation must be a function');
}

export class MotionController {
  private options: MotionOptions = {};
  private regions = new Map<Element, Region>();
  private pending = new Set<Element>();
  private seen = new Set<string>();
  private measured = new Map<Element, DOMRect>();
  private animations = new Map<Element, Animation>();
  private layouts = new Set<Element>();
  private frame: number | undefined;
  private context: PaintContext = { streaming: false, complete: false };
  private displayed = false;
  private generationAttempted = false;
  private interacted = false;
  private generation?: { run: GenerationRun; restore: () => void; timer?: number };
  private destroyed = false;
  private listening = false;
  private media?: MediaQueryList;
  private readonly win: Window | null;
  private readonly input = () => this.interact();
  private readonly viewport = () => this.cancelGeneration();
  private readonly preference = () => { if (this.reduced()) this.stop(); };

  readonly lifecycle: RenderLifecycle = {
    onMount: (node, identity, tag) => {
      if (!REGIONS.has(tag)) return;
      this.regions.set(node, { node: node as HTMLElement, identity });
      if (!this.seen.has(identity)) this.pending.add(node);
    },
    onRemove: node => {
      this.animations.get(node)?.cancel(); this.animations.delete(node);
      this.layouts.delete(node);
      this.regions.delete(node); this.pending.delete(node); this.measured.delete(node);
      if (this.generation && this.container.contains(node)) this.cancelGeneration();
    },
  };

  constructor(private container: HTMLElement, setting: MotionSetting | undefined, private onError: (message: string) => void) {
    this.win = container.ownerDocument.defaultView;
    this.configure(setting);
  }

  configure(setting: MotionSetting | undefined) {
    this.stop();
    this.options = typeof setting === 'boolean' ? { enabled: setting } : { ...setting };
    const enabled = this.options.enabled === true;
    if (enabled && !this.listening) {
      for (const type of ['pointerdown', 'focusin', 'keydown']) this.container.addEventListener(type, this.input, true);
      this.media = this.win?.matchMedia?.('(prefers-reduced-motion: reduce)');
      this.media?.addEventListener?.('change', this.preference);
      this.listening = true;
    } else if (!enabled && this.listening) this.removeListeners();
  }

  private reduced() { return this.media?.matches === true; }
  private enabled() { return this.options.enabled === true && !this.reduced() && (this.options.duration ?? 200) > 0; }
  private visible(node: Element) {
    const rect = node.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return false;
    for (let parent: Element | null = node; parent; parent = parent.parentElement) {
      const style = this.win?.getComputedStyle(parent);
      if (parent.hasAttribute('hidden') || style?.display === 'none' || style?.visibility === 'hidden') return false;
    }
    return true;
  }
  private rememberPending() {
    for (const node of this.pending) {
      const region = this.regions.get(node); if (region) this.seen.add(region.identity);
    }
    this.pending.clear();
  }

  beforeUpdate() {
    if (!this.enabled() || !this.options.layout || this.frame !== undefined) return;
    // Capture natural layout, rather than a previous animation's transformed box.
    for (const node of this.layouts) { this.animations.get(node)?.cancel(); this.animations.delete(node); }
    this.layouts.clear();
    this.measured.clear();
    let inspected = 0;
    for (const [node] of this.regions) {
      if (++inspected > MAX_ANIMATIONS) break;
      if (!this.animations.has(node) && this.visible(node)) this.measured.set(node, node.getBoundingClientRect());
    }
  }

  afterUpdate(context: PaintContext) {
    this.context = context;
    if (!this.enabled() || !this.win?.requestAnimationFrame) {
      this.rememberPending(); this.measured.clear(); this.displayed = true; return;
    }
    if (!this.pending.size && !this.measured.size) { this.displayed = true; return; }
    if (this.frame !== undefined) return;
    this.frame = this.win.requestAnimationFrame(() => {
      this.frame = undefined;
      if (this.destroyed || !this.enabled()) return;
      // A parent entrance already covers its new children; mark all as seen.
      const targets: Element[] = [];
      let inspected = 0;
      for (const node of this.pending) {
        let nested = false;
        for (let parent = node.parentElement; parent && parent !== this.container; parent = parent.parentElement) {
          if (this.pending.has(parent)) { nested = true; break; }
        }
        if (nested) continue;
        if (++inspected > MAX_ANIMATIONS) break;
        if (this.regions.has(node) && this.visible(node)) targets.push(node);
      }
      this.rememberPending();
      const generation = this.options.generation;
      const canGenerate = generation && !this.generationAttempted && !this.interacted && !this.displayed
        && this.context.complete && !this.context.streaming && targets.length > 0 && this.visible(this.container);
      this.displayed = true;
      if (canGenerate) { this.generationAttempted = true; this.measured.clear(); this.generate(generation); return; }
      const enter = this.options.enter ?? 'fade';
      targets.forEach((node, index) => {
        if (enter === 'none') return;
        const endOpacity = this.win?.getComputedStyle(node).opacity || '1';
        this.animate(node, enter === 'fade-up'
          ? [{ opacity: 0, translate: '0 8px' }, { opacity: endOpacity, translate: '0 0' }]
          : [{ opacity: 0 }, { opacity: endOpacity }], Math.min(index * (this.options.stagger ?? 0), 600));
      });
      if (this.options.layout) {
        for (const [node, before] of this.measured) {
          if (!this.regions.has(node) || !this.visible(node) || this.pending.has(node)) continue;
          // Avoid compound transforms of nested regions and animation of active controls.
          if ([...this.measured.keys()].some(parent => parent !== node && parent.contains(node))) continue;
          if (node.matches(':focus-within')) continue;
          const after = node.getBoundingClientRect();
          if ([before.left - after.left, before.top - after.top, before.width - after.width, before.height - after.height].every(delta => Math.abs(delta) < 0.5)) continue;
          const style = this.win?.getComputedStyle(node);
          this.animate(node, [
            { translate: `${before.left - after.left}px ${before.top - after.top}px`, scale: `${before.width / after.width} ${before.height / after.height}` },
            { translate: style?.translate || 'none', scale: style?.scale || 'none' },
          ], 0, true);
        }
      }
      this.measured.clear();
    });
  }

  private animate(node: Element, frames: Keyframe[], delay = 0, layout = false) {
    if (typeof node.animate !== 'function') return;
    try {
      this.animations.get(node)?.cancel();
      const animation = node.animate(frames, { duration: this.options.duration ?? 200, delay, easing: EASING, fill: 'none' });
      this.animations.set(node, animation);
      if (layout) this.layouts.add(node);
      Promise.resolve(animation.finished).then(() => {
        if (this.animations.get(node) === animation) { this.animations.delete(node); this.layouts.delete(node); }
      }, () => { if (this.animations.get(node) === animation) { this.animations.delete(node); this.layouts.delete(node); } });
    } catch (error) { this.onError(String(error)); }
  }

  private generate(factory: (element: HTMLElement) => GenerationRun) {
    // Restore inline visibility even if a trusted adapter throws after hiding UI.
    const previous = { opacity: this.container.style.opacity, clipPath: this.container.style.clipPath, filter: this.container.style.filter, transition: this.container.style.transition };
    const restore = () => Object.assign(this.container.style, previous);
    let run: GenerationRun | undefined;
    try {
      run = factory(this.container);
      if (!run || typeof run.cancel !== 'function' || typeof run.finished?.then !== 'function') throw new TypeError('Generation adapter must return { finished, cancel }');
      const active: NonNullable<typeof this.generation> = this.generation = { run, restore };
      active.timer = this.win?.setTimeout(() => {
        if (this.generation !== active) return;
        this.cancelGeneration(); this.onError('Generation animation exceeded 5000ms');
      }, GENERATION_TIMEOUT_MS);
      // The upstream overlay uses page coordinates. Cancel on movement instead of
      // leaving a stale outline over a scrolling or resized result.
      this.win?.addEventListener('scroll', this.viewport, true);
      this.win?.addEventListener('resize', this.viewport);
      Promise.resolve(run.finished).then(() => {
        if (this.generation === active) { this.win?.clearTimeout(active.timer); this.generation = undefined; this.removeViewportListeners(); restore(); }
      }, error => {
        if (this.generation === active) { this.cancelGeneration(); this.onError(String(error)); }
      });
    } catch (error) {
      try { run?.cancel?.(); } catch {}
      restore(); this.onError(String(error));
    }
  }

  cancelGeneration() {
    const active = this.generation;
    this.generation = undefined;
    this.removeViewportListeners();
    if (active) {
      this.win?.clearTimeout(active.timer);
      try { active.run.cancel(); } catch (error) { this.onError(String(error)); } finally { active.restore(); }
    }
  }
  private removeViewportListeners() {
    this.win?.removeEventListener('scroll', this.viewport, true);
    this.win?.removeEventListener('resize', this.viewport);
  }
  interact() {
    this.interacted = true; this.generationAttempted = true;
    this.stop();
  }
  private stop() {
    if (this.frame !== undefined) this.win?.cancelAnimationFrame(this.frame);
    this.frame = undefined; this.rememberPending(); this.measured.clear();
    for (const animation of this.animations.values()) { try { animation.cancel(); } catch {} }
    this.animations.clear(); this.layouts.clear(); this.cancelGeneration();
  }
  private removeListeners() {
    for (const type of ['pointerdown', 'focusin', 'keydown']) this.container.removeEventListener(type, this.input, true);
    this.media?.removeEventListener?.('change', this.preference); this.media = undefined; this.listening = false;
  }
  destroy() { this.destroyed = true; this.stop(); this.removeListeners(); this.regions.clear(); this.seen.clear(); }
}
