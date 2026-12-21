// One custom tooltip for the whole app. Elements keep using the standard
// `title` attribute (or `data-tooltip`); on first hover or keyboard focus the
// title moves to `data-tooltip` so the browser's own tooltip never appears.

const SHOW_DELAY = 450;
const WARM_WINDOW = 700;

let tip: HTMLDivElement | undefined;
let target: HTMLElement | undefined;
let timer: number | undefined;
let lastHidden = 0;

function adopt(element: HTMLElement) {
  const title = element.getAttribute('title');
  if (title) {
    element.dataset.tooltip = title;
    element.removeAttribute('title');
    if (!element.getAttribute('aria-label') && !element.textContent?.trim())
      element.setAttribute('aria-label', title);
  }
  return element.dataset.tooltip;
}

/** Place the tooltip above the element, or below when there is no room. */
export function place(
  rect: DOMRect,
  width: number,
  height: number,
  viewport: { width: number; height: number },
) {
  const gap = 8;
  const above = rect.top - height - gap;
  const top = above >= 4 ? above : Math.min(viewport.height - height - 4, rect.bottom + gap);
  const left = Math.min(viewport.width - width - 4, Math.max(4, rect.left + rect.width / 2 - width / 2));
  return { top, left, below: above < 4 };
}

function host() {
  return (document.fullscreenElement as HTMLElement | null) ?? document.body;
}

function show(element: HTMLElement) {
  const text = adopt(element);
  if (!text || !element.isConnected) return;
  tip ??= Object.assign(document.createElement('div'), { className: 'app-tooltip', role: 'tooltip' });
  if (tip.parentElement !== host()) host().append(tip);
  tip.textContent = text;
  tip.classList.remove('visible');
  const rect = element.getBoundingClientRect();
  const { top, left, below } = place(rect, tip.offsetWidth, tip.offsetHeight, {
    width: window.innerWidth,
    height: window.innerHeight,
  });
  tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  tip.dataset.side = below ? 'below' : 'above';
  requestAnimationFrame(() => tip?.classList.add('visible'));
}

function hide() {
  window.clearTimeout(timer);
  if (tip?.classList.contains('visible')) lastHidden = performance.now();
  tip?.classList.remove('visible');
  target = undefined;
}

function schedule(element: HTMLElement | null) {
  if (element === target) return;
  hide();
  if (!element || (element.matches(':disabled') && !element.dataset.tooltip && !element.title)) return;
  target = element;
  const warm = performance.now() - lastHidden < WARM_WINDOW;
  timer = window.setTimeout(() => target === element && show(element), warm ? 0 : SHOW_DELAY);
}

const find = (node: EventTarget | null) =>
  node instanceof Element ? node.closest<HTMLElement>('[title], [data-tooltip]') : null;

export function installTooltips() {
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType !== 'mouse') return;
    const element = find(event.target);
    if (element) adopt(element);
    schedule(element);
  });
  document.addEventListener('pointerout', (event) => {
    if (event.pointerType !== 'mouse') return;
    const next = find(event.relatedTarget);
    if (next !== target) schedule(next);
  });
  document.addEventListener('focusin', (event) => {
    const element = find(event.target);
    if (element && (event.target as HTMLElement).matches(':focus-visible')) schedule(element);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', (event) => event.key === 'Escape' && hide());
  window.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
}
