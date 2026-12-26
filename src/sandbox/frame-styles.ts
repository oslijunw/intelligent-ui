/** Shared control foundation. Custom visualization surfaces opt out explicitly. */
export const frameStyles = `
:root {
  color-scheme: light dark;
  --viz-text: #171717; --viz-text-secondary: #686868; --viz-text-tertiary: #888;
  --viz-card: #fff; --viz-panel: #f6f6f6; --viz-hover: #f0f0f0;
  --viz-border: #dedede; --viz-border-strong: #ccc;
  --viz-accent: #171717; --viz-accent-fg: #fff;
  --viz-success: #28734a; --viz-warning: #996300; --viz-danger: #a84437; --viz-info: #2964aa;
}
@media (prefers-color-scheme: dark) {
  :root {
    --viz-text: #ececec; --viz-text-secondary: #aaa; --viz-text-tertiary: #999;
    --viz-card: #212121; --viz-panel: #2a2a2a; --viz-hover: #333;
    --viz-border: #444; --viz-border-strong: #666;
    --viz-accent: #ececec; --viz-accent-fg: #212121;
    --viz-success: #82c99b; --viz-warning: #dfbd78; --viz-danger: #e49b91; --viz-info: #87b9f0;
  }
}
html { background: transparent; }
body { margin: 0; padding: 12px; min-width: 0; font: var(--viz-font,14px/1.6 system-ui); color: var(--viz-text); overflow-wrap: anywhere; }
*, *::before, *::after { box-sizing: border-box; }
:where(button,input,select,textarea) { font: inherit; color: inherit; }
button { cursor: pointer; touch-action: manipulation; }
:is(button,input,select,textarea):disabled { cursor: not-allowed; opacity: .4; }
:is(button,input,select,textarea):focus-visible, .viz-scroll:focus-visible {
  outline: 2px solid var(--viz-accent); outline-offset: 3px;
}

/* Ordinary actions. Interaction cells retain their own size, shape and colors. */
:where(button:not([data-viz-custom])) {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: var(--viz-button-height,36px); padding: 0 14px;
  border: 1px solid var(--viz-border-strong); border-radius: var(--viz-button-radius,999px);
  background: var(--viz-card); color: var(--viz-text);
  font-size: var(--viz-control-font-size,14px); font-weight: 500; white-space: nowrap;
}
:where(button:not([data-viz-custom])):hover:not(:disabled) { background: var(--viz-hover); }
button[data-variant="primary"]:not([data-viz-custom]) {
  background: var(--viz-accent); color: var(--viz-accent-fg); border-color: transparent;
}
button[data-variant="primary"]:hover:not(:disabled):not([data-viz-custom]) { opacity: .85; }
button[data-variant="ghost"]:not([data-viz-custom]) { background: transparent; border-color: transparent; color: var(--viz-text-secondary); }
button[data-variant="ghost"]:hover:not(:disabled):not([data-viz-custom]) { background: var(--viz-hover); color: var(--viz-text); }

:where(select,textarea,input:not([type=range]):not([type=checkbox]):not([type=radio])):not([data-viz-custom]) {
  min-width: 0; max-width: 100%; min-height: var(--viz-control-height,40px); padding: 8px 12px;
  border: 1px solid var(--viz-border-strong); border-radius: var(--viz-control-radius,12px);
  background: var(--viz-card); color: var(--viz-text); font-size: var(--viz-control-font-size,14px);
}
input::placeholder, textarea::placeholder { color: var(--viz-text-tertiary); }
textarea:not([data-viz-custom]) { resize: vertical; line-height: 1.55; }
select:not([data-viz-custom]) {
  appearance: none; padding-right: 34px; cursor: pointer;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 16 16'%3E%3Cpath d='m4 6 4 4 4-4' fill='none' stroke='%23757575' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 12px center;
}
input:is([type=checkbox],[type=radio]):not([data-viz-custom]) {
  appearance: none; display: inline-block; position: relative; flex-shrink: 0;
  width: 18px; height: 18px; margin: 0; padding: 0; vertical-align: -3px;
  border: 1.5px solid var(--viz-border-strong); border-radius: 6px;
  background: var(--viz-card); cursor: pointer;
}
input[type=checkbox]:checked:not([data-viz-custom]) { background: var(--viz-accent); border-color: var(--viz-accent); }
input[type=checkbox]:checked:not([data-viz-custom])::after {
  content: ''; position: absolute; left: 5px; top: 2px; width: 5px; height: 9px;
  border: solid var(--viz-accent-fg); border-width: 0 2px 2px 0; transform: rotate(45deg);
}
input[type=radio]:not([data-viz-custom]) { border-radius: 50%; }
input[type=radio]:checked:not([data-viz-custom]) {
  border-color: var(--viz-accent); background: radial-gradient(circle, var(--viz-accent) 0 4px, var(--viz-card) 4.5px);
}
input[type=range]:not([data-viz-custom]) {
  appearance: none; display: block; width: 100%; min-width: 0; height: 20px;
  margin: 0; padding: 0; border: 0; background: transparent; cursor: pointer;
}
input[type=range]:not([data-viz-custom])::-webkit-slider-runnable-track {
  height: 4px; border-radius: 999px;
  background: linear-gradient(to right,var(--viz-accent) var(--viz-range-fill,0%),var(--viz-border) var(--viz-range-fill,0%));
}
input[type=range]:not([data-viz-custom])::-moz-range-track { height: 4px; border-radius: 999px; background: var(--viz-border); }
input[type=range]:not([data-viz-custom])::-moz-range-progress { height: 4px; border-radius: 999px; background: var(--viz-accent); }
input[type=range]:not([data-viz-custom])::-webkit-slider-thumb {
  appearance: none; width: 18px; height: 18px; margin-top: -7px; border-radius: 50%;
  border: 1px solid var(--viz-border-strong); background: var(--viz-card); box-shadow: 0 1px 3px #0003;
}
input[type=range]:not([data-viz-custom])::-moz-range-thumb {
  width: 18px; height: 18px; border-radius: 50%; border: 1px solid var(--viz-border-strong); background: var(--viz-card);
}

/* Opt-in layout primitives, without a page-wide frame or fixed height. */
.viz-controls { display: flex; flex-wrap: wrap; align-items: end; gap: 16px 24px; min-width: 0; }
.viz-controls > .viz-field { flex: 1 1 180px; }
.viz-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.viz-field > :is(input,select,textarea) { width: 100%; }
.viz-field-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-size: 13px; color: var(--viz-text-secondary); }
.viz-field-head > :is(output,.viz-value) { color: var(--viz-text); font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
.viz-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.viz-scroll { display: block; width: 100%; max-width: 100%; min-width: 0; overflow-x: auto; overscroll-behavior-x: contain; }
img,video,canvas,svg { max-width: 100%; } audio { max-width: 100%; } [hidden] { display: none !important; }
.w-full{width:100%}.min-w-0{min-width:0}.text-base{font-size:1rem}.flex{display:flex}.grid{display:grid}.flex-col{flex-direction:column}.flex-wrap{flex-wrap:wrap}.items-center{align-items:center}.justify-between{justify-content:space-between}.gap-2{gap:8px}.gap-4{gap:16px}.space-y-2>*+*{margin-top:8px}.space-y-4>*+*{margin-top:16px}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}
`;
