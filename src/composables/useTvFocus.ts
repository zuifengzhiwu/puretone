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
  if (rect.width <= 0 || rect.height <= 0 || element.offsetParent === null) return false;
  if (element.closest('.tabbar-holder, .bottom-veil')) return false;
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

function inSidebar(element: HTMLElement): boolean {
  return Boolean(element.closest('.tablet-sidebar'));
}

function centerOf(element: HTMLElement): { x: number; y: number } {
  const rect = rectOf(element);
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/**
 * Pick the best neighbour in the requested direction.
 * - The candidate must be meaningfully ahead along the axis (> 8px).
 * - Heavy penalty for sideways drift so we move along rows/columns instead of
 *   jumping from the sidebar straight to the far-away avatar button.
 * - A small bonus for vertical/horizontal alignment keeps navigation intuitive.
 */
function focusNext(dx: number, dy: number): void {
  const items = collectFocusable();
  if (items.length === 0) return;

  const active = document.activeElement;
  const current = active instanceof HTMLElement && items.includes(active) ? active : items[0];
  const origin = centerOf(current);
  const originRect = rectOf(current);

  // Left/Right crossing the sidebar boundary should enter/leave the content
  // pane, not bounce onto the avatar button that sits above the nav buttons.
  const currentInSidebar = inSidebar(current);
  let candidates = items;
  if (dx !== 0) {
    const crossToContent = currentInSidebar && dx > 0;
    const crossToSidebar = !currentInSidebar && dx < 0;
    if (crossToContent || crossToSidebar) {
      candidates = items.filter((item) => inSidebar(item) === crossToSidebar);
      if (candidates.length === 0) candidates = items;
    }
  }

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const item of candidates) {
    if (item === current) continue;
    const point = centerOf(item);
    const diffX = point.x - origin.x;
    const diffY = point.y - origin.y;

    const along = dx !== 0 ? diffX * dx : diffY * dy;
    if (along <= 8) continue;

    const across = dx !== 0 ? Math.abs(diffY) : Math.abs(diffX);
    const originSpan = dx !== 0 ? originRect.height : originRect.width;
    const itemSpan = dx !== 0 ? rectOf(item).height : rectOf(item).width;
    const tolerance = Math.max(originSpan, itemSpan) * 0.75;

    // Anything beyond the alignment tolerance is a far-off sideways jump.
    const penalty = across > tolerance ? (across - tolerance) * 6 : across * 1.5;
    // Off-screen targets are a fallback for long lists inside scroll containers:
    // focus + scrollIntoView will bring them into view, but they never steal focus
    // from a valid on-screen neighbour.
    const score = along + penalty + (isInViewport(item) ? 0 : 2000);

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
    if (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
  }

  if (collectFocusable().length === 0) return;
  event.preventDefault();
  focusNext(direction[0], direction[1]);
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
  primeInitialFocus();
}
