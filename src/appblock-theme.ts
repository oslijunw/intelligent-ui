const tokens: Record<string, string> = {
  '--viz-text': '--dil-text', '--viz-text-secondary': '--dil-text-secondary', '--viz-card': '--dil-surface',
  '--viz-panel': '--dil-surface-2', '--viz-border': '--dil-border', '--viz-accent': '--dil-accent', '--viz-accent-fg': '--dil-accent-fg',
  '--viz-border-strong': '--dil-border-strong', '--viz-hover': '--dil-hover', '--viz-text-tertiary': '--dil-text-tertiary',
  '--viz-success': '--dil-success', '--viz-warning': '--dil-warning', '--viz-danger': '--dil-danger', '--viz-info': '--dil-info',
};
export function appBlockTheme(container: HTMLElement): Record<string, string> {
  const style = container.ownerDocument.defaultView!.getComputedStyle(container), values: Record<string, string> = {};
  for (const [key, token] of Object.entries(tokens)) {
    // Optional AppBlock-only colors must not recolor native DIL controls.
    const value = style.getPropertyValue('--iui-appblock-' + key.slice('--viz-'.length)).trim()
      || style.getPropertyValue(token).trim();
    if (value) values[key] = value;
  }
  if (style.font) values['--viz-font'] = style.font;
  values['--viz-button-radius'] = '999px';
  values['--viz-button-height'] = '36px';
  values['--viz-control-radius'] = '12px';
  values['--viz-control-height'] = '40px';
  values['--viz-control-font-size'] = '14px';
  return values;
}

/** Observe relevant ancestors, not every mutation in the document or the app's DOM. */
export function watchAppBlockTheme(container: HTMLElement, update: (theme: Record<string, string>) => void) {
  let signature = '', queued = false, disposed = false;
  const sync = () => {
    queued = false; if (disposed) return;
    const theme = appBlockTheme(container), next = JSON.stringify(theme);
    if (signature !== next) { signature = next; update(theme); }
  };
  const schedule = () => { if (!queued) { queued = true; void Promise.resolve().then(sync); } };
  const view = container.ownerDocument.defaultView!;
  const observer = new view.MutationObserver(schedule);
  let node: Element | null = container;
  while (node) {
    observer.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode'] });
    node = node.parentElement ?? ((node.getRootNode() as ShadowRoot).host || null);
  }
  const media = view.matchMedia?.('(prefers-color-scheme: dark)'); media?.addEventListener?.('change', schedule);
  const root = container.getRootNode(); root.addEventListener('load', schedule, true);
  sync();
  return () => { disposed = true; observer.disconnect(); media?.removeEventListener?.('change', schedule); root.removeEventListener('load', schedule, true); };
}
