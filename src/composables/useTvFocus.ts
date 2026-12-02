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

function isVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && element.offsetParent !== null;
}

function collectFocusable(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
}

function centerOf(element: HTMLElement): { x: number; y: number } {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function focusNext(dx: number, dy: number): void {
  const items = collectFocusable();
  if (items.length === 0) return;

  const active = document.activeElement;
  const current = active instanceof HTMLElement && items.includes(active) ? active : items[0];
  const origin = centerOf(current);

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const item of items) {
    if (item === current) continue;
    const point = centerOf(item);
    const diffX = point.x - origin.x;
    const diffY = point.y - origin.y;
    const along = dx !== 0 ? diffX * dx : diffY * dy;
    const across = dx !== 0 ? Math.abs(diffY) : Math.abs(diffX);
    if (along <= 0) continue;
    const score = along + across * 3;
    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }

  if (!best) return;
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
  }, 500);
}

export function installTvFocus(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!window.matchMedia('(min-width: 1024px)').matches) return;

  installed = true;
  document.documentElement.classList.add('tv-mode');
  window.addEventListener('keydown', onKeyDown, true);
  primeInitialFocus();
}
