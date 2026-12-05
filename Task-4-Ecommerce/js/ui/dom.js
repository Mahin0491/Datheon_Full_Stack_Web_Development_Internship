import { createSvgIcon, PLACEHOLDER_IMAGE_PATH } from '../utils.js';

export const STAR_SVG_ELEMENTS = [
  {
    tag: 'path',
    attrs: {
      d: 'M12 2.5L14.95 8.48L21.55 9.44L16.77 14.09L17.9 20.66L12 17.56L6.1 20.66L7.23 14.09L2.45 9.44L9.05 8.48L12 2.5Z',
      fill: 'currentColor',
    },
  },
];

export const ERROR_SVG_ELEMENTS = [
  {
    tag: 'circle',
    attrs: { cx: '12', cy: '12', r: '9.5', stroke: 'currentColor', 'stroke-width': '1.8' },
  },
  {
    tag: 'path',
    attrs: { d: 'M12 7.5V13', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' },
  },
  { tag: 'circle', attrs: { cx: '12', cy: '16.5', r: '1.1', fill: 'currentColor' } },
];

export const EMPTY_SEARCH_SVG_ELEMENTS = [
  {
    tag: 'circle',
    attrs: { cx: '10.5', cy: '10.5', r: '6.5', stroke: 'currentColor', 'stroke-width': '1.8' },
  },
  {
    tag: 'path',
    attrs: { d: 'M15.5 15.5L20 20', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round' },
  },
];

/**
 * Attach safe local image fallback on image load errors without looping.
 */
export function attachImageFallback(imgElement, altText) {
  if (!imgElement) {
    return;
  }
  imgElement.alt = altText || 'Product image';
  imgElement.addEventListener('error', () => {
    if (imgElement.dataset.fallbackApplied === 'true') {
      return;
    }
    imgElement.dataset.fallbackApplied = 'true';
    imgElement.src = PLACEHOLDER_IMAGE_PATH;
  });
}

/**
 * Create accessible star rating markup via safe DOM APIs.
 */
export function createRatingBlock(rating) {
  const wrap = document.createElement('div');
  wrap.className = 'product-rating';

  const star = createSvgIcon(STAR_SVG_ELEMENTS, { className: 'rating-star' });
  const score = document.createElement('span');
  score.className = 'rating-score';
  score.textContent = Number(rating?.rate ?? 0).toFixed(1);

  const count = document.createElement('span');
  count.className = 'rating-count';
  count.textContent = `(${Number(rating?.count ?? 0)} reviews)`;

  wrap.append(star, score, count);
  return wrap;
}

/**
 * Create a stock status badge element (`In Stock`, `Only N left`, or `Out of Stock`).
 */
export function createStockBadge(stockQty, lowStockThreshold = 5) {
  const pill = document.createElement('span');
  const qty = Number.isInteger(stockQty) ? stockQty : 0;
  const threshold = Number.isInteger(lowStockThreshold) ? lowStockThreshold : 5;

  if (qty <= 0) {
    pill.className = 'stock-pill is-out-of-stock';
    pill.textContent = 'Out of Stock';
  } else if (qty <= threshold) {
    pill.className = 'stock-pill is-low-stock';
    pill.textContent = `Low Stock (${qty})`;
  } else {
    pill.className = 'stock-pill is-in-stock';
    pill.textContent = 'In Stock';
  }

  return pill;
}

/**
 * Display a brief accessible live toast message.
 */
export function showToast(toastRegion, message, variant = 'default') {
  if (!toastRegion || !message) {
    return;
  }

  const toast = document.createElement('div');
  toast.className = variant === 'warning' ? 'toast is-warning' : 'toast';
  toast.textContent = message;

  while (toastRegion.children.length >= 1) {
    toastRegion.firstElementChild.remove();
  }

  toastRegion.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 2400);
}

/**
 * Query visible, focusable descendants inside a dialog container.
 */
export function getFocusableElements(container) {
  if (!container) {
    return [];
  }
  const selectors =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll(selectors)).filter(
    (el) => !el.hidden && el.offsetParent !== null
  );
}

/**
 * Lock or unlock background `#app-shell` and body scroll while a modal overlay is active.
 */
export function setBackgroundShellLocked(locked, appShell = document.getElementById('app-shell')) {
  document.body.classList.toggle('is-overlay-open', Boolean(locked));
  if (!appShell) return;
  appShell.inert = Boolean(locked);
  if (locked) {
    appShell.setAttribute('aria-hidden', 'true');
  } else {
    appShell.removeAttribute('aria-hidden');
  }
}

/**
 * Trap Tab / Shift+Tab focus cleanly within an open accessible dialog container.
 */
export function trapDialogTabKey(event, container) {
  if (!event || event.key !== 'Tab' || !container) return;
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus?.();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
