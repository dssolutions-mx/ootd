/**
 * After a server action the page re-renders and the button that had focus is often gone (the moment
 * collapsed, the chip disappeared). Once the new UI is painted, put focus somewhere meaningful instead of
 * letting it fall to <body>: the element matching `selector`, else the page heading.
 */
export function focusAfterUpdate(selector: string): void {
  // The server action resolves before the refreshed page is committed, so wait (up to 3 s) until the
  // focused element is actually gone. If focus is still somewhere real, leave it alone.
  const started = performance.now();
  const tick = () => {
    const active = document.activeElement;
    const lost = !active || active === document.body || !active.isConnected;
    if (!lost) {
      if (performance.now() - started < 3000) setTimeout(tick, 50);
      return;
    }
    const target = document.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>('main h1, h1');
    if (!target) return;
    if (!target.matches('a[href], button, input, select, textarea, [tabindex]')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  };
  setTimeout(tick, 50); // timers, not animation frames: those pause in background tabs
}

/** A CSS attribute-selector value, quoted. */
export const attr = (value: string) => JSON.stringify(value);
