import type { ComponentHandle } from './policy';

const speeds = [0.25, 0.5, 1, 1.5, 2, 4];
const clock = (seconds: number) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

/** One playback clock per message. Only the host can advance it. */
export class Timeline {
  private owner?: HTMLElement;
  private time = 0;
  private ready = false;
  private inFlight?: number;
  private displayed = 0;
  private pending = false;
  private sync?: () => void;
  private pause?: () => void;

  constructor(private container: HTMLElement, private send: (seconds: number) => void) {}

  setReady(ready: boolean) {
    if (this.ready === ready) return;
    this.ready = ready;
    if (!ready) this.pending = false;
    this.sync?.();
  }

  private request() {
    if (!this.ready || !this.owner) return;
    if (this.inFlight !== undefined) { this.pending = true; return; }
    this.inFlight = this.time;
    this.send(this.time);
  }

  painted() {
    this.displayed = this.inFlight ?? this.displayed;
    this.inFlight = undefined;
    if (this.pending) { this.pending = false; this.request(); }
  }

  fail(reset = false) {
    this.inFlight = undefined;
    this.pending = false;
    if (reset) this.displayed = 0;
    this.time = this.displayed;
    this.pause?.();
  }

  create = (): ComponentHandle => {
    const doc = this.container.ownerDocument, win = doc.defaultView!;
    const node = doc.createElement('div');
    node.className = 'iui-timeline';
    if (this.owner) {
      node.textContent = '每条消息仅支持一个时间轴';
      return { node, childHost: null, update() {} };
    }
    this.owner = node;
    const play = doc.createElement('button'), replay = doc.createElement('button');
    play.type = replay.type = 'button';
    play.className = 'dil-button dil-size-sm dil-variant-solid';
    replay.className = 'dil-button dil-size-sm dil-variant-secondary';
    replay.textContent = '重播';
    const track = doc.createElement('div'), range = doc.createElement('input');
    track.className = 'dil-slider'; range.type = 'range'; range.step = 'any';
    range.setAttribute('aria-label', '播放进度');
    track.append(range);
    const label = doc.createElement('span'), rate = doc.createElement('button');
    rate.type = 'button'; rate.className = 'dil-button dil-size-sm dil-variant-secondary';
    rate.title = '切换倍速';
    node.append(play, replay, track, label, rate);
    let duration = 0, fps = 24, speed = 1, baseSpeed = 1, loop = false;
    let playing = false, initialized = false, visible = !win.IntersectionObserver;
    let frame: number | undefined, last: number | undefined, due = 0;
    const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)');
    const display = () => {
      const text = duration ? clock(this.time) + ' / ' + clock(duration) : '请设置有效时长';
      if (label.textContent !== text) label.textContent = text;
      range.value = String(this.time);
      track.style.setProperty('--fill', (duration ? this.time / duration * 100 : 0) + '%');
      range.setAttribute('aria-valuetext', text);
    };
    const seek = (seconds: number) => {
      this.time = seconds;
      display();
      this.request();
    };
    const tick = (now: number) => {
      frame = undefined;
      if (last === undefined) { last = now; due = now + 1000 / fps; }
      if (now + 0.01 >= due) {
        const next = this.time + (now - last) * speed / 1000;
        last = now;
        due += (1 + Math.floor((now + 0.01 - due) * fps / 1000)) * 1000 / fps;
        if (next >= duration && !loop) { pause(); seek(duration); return; }
        seek(next % duration);
      }
      if (playing && last !== undefined && frame === undefined) frame = win.requestAnimationFrame(tick);
    };
    const sync = this.sync = () => {
      const enabled = this.ready && duration > 0;
      for (const control of [play, replay, range, rate]) control.disabled = !enabled;
      play.textContent = playing ? '暂停' : '播放';
      rate.textContent = speed + '×';
      rate.setAttribute('aria-label', '切换倍速，当前 ' + speed + ' 倍');
      if (playing && enabled && visible && !doc.hidden) {
        if (frame === undefined) frame = win.requestAnimationFrame(tick);
      } else {
        if (frame !== undefined) win.cancelAnimationFrame(frame);
        frame = last = undefined;
      }
    };
    const pause = this.pause = () => { playing = false; display(); sync(); };
    const onPreference = () => { if (reduced?.matches) pause(); };
    const observer = win.IntersectionObserver ? new win.IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      sync();
    }) : undefined;
    observer?.observe(this.container);
    doc.addEventListener('visibilitychange', sync);
    reduced?.addEventListener?.('change', onPreference);
    play.onclick = () => {
      playing = !playing;
      if (playing && this.time >= duration) seek(0);
      sync();
    };
    replay.onclick = () => { playing = true; last = undefined; seek(0); sync(); };
    range.oninput = () => { last = undefined; seek(range.valueAsNumber); };
    rate.onclick = () => { speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length]; sync(); };
    const update = (props: Record<string, any>) => {
      const next = typeof props.duration === 'string' ? Number(props.duration) : props.duration;
      const length = Number.isFinite(next) && next > 0 ? next : 0;
      const fpsValue = typeof props.fps === 'string' ? Number(props.fps) : props.fps;
      const target = Number.isFinite(fpsValue) ? Math.min(30, Math.max(1, fpsValue)) : 24;
      const speedValue = typeof props.speed === 'string' ? Number(props.speed) : props.speed;
      const initialSpeed = speeds.includes(speedValue) ? speedValue : 1;
      if (initialized && duration === length && fps === target && baseSpeed === initialSpeed && loop === !!props.loop) return;
      if (!initialized || baseSpeed !== initialSpeed) speed = baseSpeed = initialSpeed;
      if (!initialized) playing = !!props.autoplay && !reduced?.matches;
      initialized = true;
      duration = length; fps = target; loop = !!props.loop;
      range.max = String(duration);
      if (this.time > duration) {
        this.time = duration;
        // The patcher is still updating the tree. Seek only after it returns.
        queueMicrotask(() => { if (this.owner === node) this.request(); });
      }
      display(); sync();
    };
    return { node, childHost: null, update, destroy: () => {
      pause(); observer?.disconnect();
      doc.removeEventListener('visibilitychange', sync);
      reduced?.removeEventListener?.('change', onPreference);
      this.sync = this.pause = this.owner = undefined;
      this.pending = false;
    } };
  };
}
