const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const DIRECTIONS: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

let installed = false;

/**
 * Android TV reports a 2x density, so a 1920x1080 panel exposes a 960x540 CSS
 * viewport. Anything >= 720px is a landscape big screen for this app (the
 * tablet sidebar itself kicks in at md=768px).
 */
function isTvViewport(): boolean {
  return window.matchMedia('(min-width: 720px) and (orientation: landscape)').matches;
}

function rectOf(element: HTMLElement): DOMRect {
  return element.getBoundingClientRect();
}

/** Only focus elements that are actually rendered (may live inside a scroll container). */
function isVisible(element: HTMLElement): boolean {
  const rect = rectOf(element);
  // position:fixed elements have offsetParent === null, so never use it to
  // decide visibility. A zero-size rect already covers display:none subtrees.
  if (rect.width <= 0 || rect.height <= 0) return false;
  // Persistent chrome sits visually on top of scrolling lists; if it stays in
  // the focus pool it interrupts list navigation (jump to mini player, then
  // snap back to the top of the list).
  if (element.closest('.tabbar-holder, .bottom-veil, .mini-holder')) return false;
  const style = window.getComputedStyle(element);
  if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') return false;
  return true;
}

/** Prefer targets already on screen; off-screen ones are a fallback for scrolling lists. */
function isInViewport(element: HTMLElement): boolean {
  const rect = rectOf(element);
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  return centerX >= 0 && centerX <= window.innerWidth && centerY >= 0 && centerY <= window.innerHeight;
}

function collectFocusable(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
}

/** The topmost open sheet/modal. While it is open, D-pad focus must stay inside it. */
function topOverlay(): HTMLElement | null {
  // Sheets are position:fixed => offsetParent is always null. Use rendered
  // geometry instead, otherwise no overlay is ever detected and D-pad focus
  // stays on the page behind the login sheet.
  const overlays = Array.from(document.querySelectorAll<HTMLElement>('.lg-scrim')).filter((el) => {
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' &&
      style.visibility !== 'hidden' && style.opacity !== '0';
  });
  return overlays.length > 0 ? overlays[overlays.length - 1] : null;
}

function inSidebar(element: HTMLElement): boolean {
  return Boolean(element.closest('.tablet-sidebar'));
}

function centerOf(element: HTMLElement): { x: number; y: number } {
  const rect = rectOf(element);
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function focusNext(dx: number, dy: number): void {
  const items = collectFocusable();
  if (items.length === 0) return;

  const overlay = topOverlay();
  const pool = overlay
    ? items.filter((el) => overlay.contains(el))
    : items.filter((el) => !el.closest('.lg-scrim'));
  if (pool.length === 0) return;

  const active = document.activeElement;
  const current = active instanceof HTMLElement && pool.includes(active) ? active : pool[0];
  const origin = centerOf(current);
  const originRect = rectOf(current);

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const item of pool) {
    if (item === current) continue;
    const point = centerOf(item);
    const diffX = point.x - origin.x;
    const diffY = point.y - origin.y;

    const along = dx !== 0 ? diffX * dx : diffY * dy;
    if (along <= 4) continue;

    const across = dx !== 0 ? Math.abs(diffY) : Math.abs(diffX);
    const originSpan = dx !== 0 ? originRect.height : originRect.width;
    const itemSpan = dx !== 0 ? rectOf(item).height : rectOf(item).width;
    const tolerance = Math.max(originSpan, itemSpan) * 1.1;
    // A sibling in the same row/column must always win over something in a
    // different row. Previously a small along-distance into a lower element
    // (e.g. a chart next to a tab row) beat the real next tab. Make crossing
    // the perpendicular axis expensive enough that same-line targets win.
    const penalty = across > tolerance
      ? 600 + (across - tolerance) * 3
      : across * 0.8;

    // Sidebar crossing is a gentle preference, never a hard filter: content rows
    // must still allow left/right movement between sibling cards.
    const score = along + penalty + (isInViewport(item) ? 0 : 1200) +
      (inSidebar(current) !== inSidebar(item) ? 120 : 0);

    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }

  if (!best) return;
  best.focus({ preventScroll: false });
  best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}

function onKeyDown(event: KeyboardEvent): void {
  const direction = DIRECTIONS[event.key];
  if (!direction) return;

  const target = event.target;
  if (target instanceof HTMLElement) {
    if (target.isContentEditable) return;
    const tag = target.tagName;
    // Keep Left/Right for the text caret inside inputs, but allow Up/Down to leave.
    if ((tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') && direction[0] !== 0) return;
  }

  // When a sheet/modal just opened, the first D-pad press enters it instead of
  // wandering around the page behind it.
  const overlay = topOverlay();
  if (overlay) {
    const active = document.activeElement;
    if (!(active instanceof Node && overlay.contains(active))) {
      event.preventDefault();
      const first = collectFocusable().find((el) => overlay.contains(el));
      first?.focus({ preventScroll: true });
      return;
    }
  }

  if (collectFocusable().length === 0) return;
  event.preventDefault();
  focusNext(direction[0], direction[1]);
}

/** Re-prime focus after route changes so each new page is immediately navigable. */
function watchRoute(): void {
  let last = window.location.hash;
  const reprime = () => {
    if (window.location.hash === last) return;
    last = window.location.hash;
    window.setTimeout(() => {
      if (topOverlay()) return;
      const nav = document.querySelector<HTMLElement>('.tablet-sidebar nav button');
      if (nav) nav.focus({ preventScroll: true });
    }, 450);
  };
  window.addEventListener('hashchange', reprime);
  window.addEventListener('popstate', reprime);
}

function primeInitialFocus(): void {
  let attempts = 0;
  const timer = window.setInterval(() => {
    attempts += 1;
    const navButton = document.querySelector<HTMLElement>('.tablet-sidebar nav button');
    if (navButton) {
      navButton.focus({ preventScroll: true });
      window.clearInterval(timer);
      return;
    }
    if (attempts >= 24) window.clearInterval(timer);
  }, 250);
}

export function installTvFocus(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!isTvViewport()) return;

  installed = true;
  document.documentElement.classList.add('tv-mode');
  window.addEventListener('keydown', onKeyDown, true);
  watchRoute();
  primeInitialFocus();
}
