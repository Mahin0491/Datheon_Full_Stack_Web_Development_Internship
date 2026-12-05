/**
 * Shared formatting, validation, sanitization, and safe DOM helpers for AromaByte.
 */

export const PLACEHOLDER_IMAGE_PATH = './assets/images/placeholder-product.svg';

const UUID_V1_TO_V8_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CATEGORY_LABELS = Object.freeze({
  electronics: 'Electronics',
  jewelry: 'Jewelry',
  jewelery: 'Jewelry',
  'mens-clothing': "Men's Clothing",
  "men's clothing": "Men's Clothing",
  'womens-clothing': "Women's Clothing",
  "women's clothing": "Women's Clothing",
});

/**
 * Convert a dollar amount (number or numeric string) into integer cents safely.
 * Returns null if the input is not a valid finite non-negative amount.
 */
export function toCents(amount) {
  const numeric = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1_000_000) {
    return null;
  }
  return Math.round((numeric + Number.EPSILON) * 100);
}

/**
 * Convert integer cents to a rounded 2-decimal dollar number.
 */
export function centsToDollars(cents) {
  if (!Number.isFinite(cents)) {
    return 0;
  }
  return Math.round(cents) / 100;
}

/**
 * Format integer cents as a USD currency string (e.g. 10995 -> "$109.95").
 * Preserved for Phase 0 compatibility; prefer formatMinorCurrency for BDT/USD.
 */
export function formatCurrency(cents) {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeCents / 100);
}

/**
 * Format integer minor units (poisha for BDT, cents for USD) without floating-point division.
 */
export function formatMinorCurrency(minorUnits, currency = 'BDT') {
  const code = String(currency || 'BDT').toUpperCase() === 'USD' ? 'USD' : 'BDT';
  const symbol = code === 'USD' ? '$' : '৳';
  const safe = Number.isFinite(minorUnits) ? Math.round(minorUnits) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const major = Math.floor(abs / 100);
  const minor = abs % 100;
  const majorFormatted = new Intl.NumberFormat('en-US').format(major);
  return `${negative ? '-' : ''}${symbol}${majorFormatted}.${String(minor).padStart(2, '0')}`;
}

/**
 * Map raw FakeStoreAPI or Supabase category slugs/names into clean display labels.
 */
export function formatCategoryLabel(rawCategory) {
  if (typeof rawCategory !== 'string' || !rawCategory.trim()) {
    return 'General';
  }
  const normalized = rawCategory.trim().toLowerCase();
  if (CATEGORY_LABELS[normalized]) {
    return CATEGORY_LABELS[normalized];
  }
  return normalized.replace(/[-_]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * Validate legacy FakeStoreAPI numeric product IDs as positive finite integers.
 */
export function parseValidProductId(id) {
  const numeric = typeof id === 'number' ? id : Number(id);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    return null;
  }
  return numeric;
}

/**
 * Strictly validate an RFC-4122 UUID string. Legacy integer IDs are rejected.
 */
export function parseValidUuid(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim().toLowerCase();
  return UUID_V1_TO_V8_REGEX.test(trimmed) ? trimmed : null;
}

/**
 * Validate a product identifier supporting either a strict UUID or legacy positive integer.
 */
export function parseProductIdentifier(value) {
  const uuid = parseValidUuid(value);
  if (uuid) {
    return uuid;
  }
  return parseValidProductId(value);
}

/**
 * Sanitize external or local image URLs, rejecting unsafe schemes such as javascript: or data:.
 */
export function sanitizeImageUrl(rawUrl, fallback = PLACEHOLDER_IMAGE_PATH) {
  if (typeof rawUrl !== 'string') {
    return fallback;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return fallback;
  }
  if (trimmed.startsWith('./assets/') || trimmed.startsWith('assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

/**
 * Build an inline SVG icon safely via DOM namespace APIs (zero innerHTML).
 */
export function createSvgIcon(elements, { viewBox = '0 0 24 24', className = '' } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  if (className) {
    svg.setAttribute('class', className);
  }

  for (const spec of elements) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', spec.tag);
    for (const [attr, value] of Object.entries(spec.attrs)) {
      node.setAttribute(attr, String(value));
    }
    svg.appendChild(node);
  }

  return svg;
}

/**
 * Build a safe internal storefront href while preserving `?local_config=1` during local dev.
 */
export function buildStorePageHref(
  pageFile,
  queryParams = '',
  { hash = '', locationObj = globalThis.location } = {}
) {
  const currentParams = new URLSearchParams(locationObj?.search || '');
  const merged = new URLSearchParams(queryParams);
  if (currentParams.get('local_config') === '1' && !merged.has('local_config')) {
    merged.set('local_config', '1');
  }
  const qs = merged.toString();
  const suffix = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : '';
  return `${qs ? `./${pageFile}?${qs}` : `./${pageFile}`}${suffix}`;
}

/**
 * Preserve `?local_config=1` across static relative `.html` navigation links in local sessions.
 */
export function syncLocalConfigLinks(root = globalThis.document, { locationObj = globalThis.location } = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const currentParams = new URLSearchParams(locationObj?.search || '');
  if (currentParams.get('local_config') !== '1') return;

  for (const anchor of root.querySelectorAll('a[href]')) {
    const rawHref = anchor.getAttribute('href') || '';
    if (!/^\.\/[a-z0-9_-]+\.html(?:[?#].*)?$/i.test(rawHref)) continue;
    const hashIdx = rawHref.indexOf('#');
    const pathAndQuery = hashIdx >= 0 ? rawHref.slice(0, hashIdx) : rawHref;
    const hashPart = hashIdx >= 0 ? rawHref.slice(hashIdx) : '';
    const qIdx = pathAndQuery.indexOf('?');
    const filePart = qIdx >= 0 ? pathAndQuery.slice(2, qIdx) : pathAndQuery.slice(2);
    const queryPart = qIdx >= 0 ? pathAndQuery.slice(qIdx + 1) : '';
    anchor.setAttribute(
      'href',
      buildStorePageHref(filePart, queryPart, { hash: hashPart, locationObj })
    );
  }
}
