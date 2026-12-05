import {
  parseProductIdentifier,
  parseValidProductId,
  sanitizeImageUrl,
  toCents,
} from './utils.js';

export const CART_STORAGE_KEY = 'aromabyte_cart_v1';
export const SIMULATED_TAX_RATE = 0.08; // Preserved legacy Phase 0 helper constant
export const FLAT_SHIPPING_CENTS = 799;
export const FREE_SHIPPING_THRESHOLD_CENTS = 10_000;
export const MAX_ITEM_QTY = 99;

let cart = [];
let storageAdapter = null;
const listeners = new Set();

function resolveStorage() {
  if (storageAdapter) {
    return storageAdapter;
  }
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Allow injecting a custom storage implementation (primarily for deterministic unit tests).
 */
export function setCartStorage(customStorage) {
  storageAdapter = customStorage;
}

function cloneCartItems(items) {
  return items.map((item) => ({ ...item }));
}

function notifySubscribers() {
  const snapshot = cloneCartItems(cart);
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function persistCart() {
  const storage = resolveStorage();
  if (!storage) {
    return false;
  }
  try {
    const payload = JSON.stringify({
      version: 2,
      updatedAt: Date.now(),
      items: cart,
    });
    storage.setItem(CART_STORAGE_KEY, payload);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate and normalize a cart item from API input, Supabase catalog, or LocalStorage.
 * Supports UUID primary keys and legacy positive integer IDs without compromising validation.
 */
export function normalizeCartItem(raw, { requireQty = false } = {}) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const id = parseProductIdentifier(raw.id);
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';

  const basePricePoisha =
    Number.isInteger(raw.basePricePoisha) && raw.basePricePoisha >= 0
      ? raw.basePricePoisha
      : null;

  let priceCents = null;
  if (Number.isInteger(raw.priceCents) && raw.priceCents >= 0 && raw.priceCents <= 100_000_000) {
    priceCents = raw.priceCents;
  } else if (raw.price !== undefined) {
    priceCents = toCents(raw.price);
  } else if (basePricePoisha !== null) {
    priceCents = Math.round(basePricePoisha / 120);
  }

  if (id === null || !title || (priceCents === null && basePricePoisha === null)) {
    return null;
  }

  let qty = 1;
  if (requireQty || raw.qty !== undefined || raw.quantity !== undefined) {
    const rawQty = raw.qty !== undefined ? raw.qty : raw.quantity;
    const parsedQty = Number(rawQty);
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      return null;
    }
    qty = Math.min(MAX_ITEM_QTY, parsedQty);
  }

  const stockQty =
    Number.isInteger(raw.stockQty) && raw.stockQty >= 0 ? raw.stockQty : null;
  if (stockQty !== null && stockQty > 0) {
    qty = Math.min(qty, stockQty);
  }

  const category =
    typeof raw.category === 'string' && raw.category.trim()
      ? raw.category.trim().toLowerCase()
      : 'general';

  return {
    id,
    legacyId: parseValidProductId(raw.legacyId ?? (typeof id === 'number' ? id : null)),
    slug: typeof raw.slug === 'string' ? raw.slug.trim() : '',
    sku: typeof raw.sku === 'string' ? raw.sku.trim() : '',
    title: title.slice(0, 220),
    price: (priceCents ?? 0) / 100,
    priceCents: priceCents ?? 0,
    basePricePoisha,
    usdOverrideCents:
      Number.isInteger(raw.usdOverrideCents) && raw.usdOverrideCents >= 0
        ? raw.usdOverrideCents
        : null,
    weightGrams:
      Number.isInteger(raw.weightGrams) && raw.weightGrams > 0 ? raw.weightGrams : 500,
    isOversized: Boolean(raw.isOversized),
    stockQty,
    image: sanitizeImageUrl(raw.image),
    category,
    qty,
  };
}

/**
 * Load and validate cart items from LocalStorage, recovering cleanly from corrupted data.
 */
export function initCart() {
  const storage = resolveStorage();
  if (!storage) {
    cart = [];
    return { items: [], recoveredFromCorruption: false };
  }

  let rawText = null;
  try {
    rawText = storage.getItem(CART_STORAGE_KEY);
  } catch {
    cart = [];
    return { items: [], recoveredFromCorruption: false };
  }

  if (rawText === null || rawText === '') {
    cart = [];
    return { items: [], recoveredFromCorruption: false };
  }

  let recoveredFromCorruption = false;
  let parsed = null;

  try {
    parsed = JSON.parse(rawText);
  } catch {
    recoveredFromCorruption = true;
  }

  let rawItems = null;
  if (!recoveredFromCorruption) {
    if (Array.isArray(parsed)) {
      rawItems = parsed;
    } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
      rawItems = parsed.items;
    } else {
      recoveredFromCorruption = true;
    }
  }

  const validatedById = new Map();
  if (Array.isArray(rawItems)) {
    for (const entry of rawItems) {
      const normalized = normalizeCartItem(entry, { requireQty: true });
      if (!normalized) {
        recoveredFromCorruption = true;
        continue;
      }

      const key = String(normalized.id);
      const existing = validatedById.get(key);
      if (existing) {
        existing.qty = Math.min(MAX_ITEM_QTY, existing.qty + normalized.qty);
        recoveredFromCorruption = true;
      } else {
        validatedById.set(key, normalized);
      }
    }
  }

  cart = Array.from(validatedById.values());
  if (recoveredFromCorruption) {
    persistCart();
  }

  notifySubscribers();
  return {
    items: cloneCartItems(cart),
    recoveredFromCorruption,
  };
}

/**
 * Reconcile legacy numeric or cached LocalStorage cart entries with the live catalog.
 * Migrates matching legacy IDs (1..20) to canonical UUIDs and refreshes BDT base prices/stock.
 */
export function reconcileCartWithCatalog(catalogProducts) {
  if (!Array.isArray(catalogProducts) || catalogProducts.length === 0 || cart.length === 0) {
    return getCart();
  }

  const byId = new Map();
  const byLegacyId = new Map();
  for (const product of catalogProducts) {
    byId.set(String(product.id), product);
    if (product.legacyId) {
      byLegacyId.set(product.legacyId, product);
    }
  }

  const merged = new Map();
  let changed = false;

  for (const item of cart) {
    const match =
      byId.get(String(item.id)) ||
      (item.legacyId ? byLegacyId.get(item.legacyId) : null) ||
      (typeof item.id === 'number' ? byLegacyId.get(item.id) : null);

    if (!match) {
      merged.set(String(item.id), item);
      continue;
    }

    if (match.stockQty === 0) {
      changed = true;
      continue;
    }

    const updated = normalizeCartItem(
      {
        ...match,
        qty: item.qty,
      },
      { requireQty: true }
    );

    if (!updated) {
      continue;
    }

    if (String(updated.id) !== String(item.id) || updated.basePricePoisha !== item.basePricePoisha) {
      changed = true;
    }

    const key = String(updated.id);
    const existing = merged.get(key);
    if (existing) {
      const cap = existing.stockQty !== null ? Math.min(MAX_ITEM_QTY, existing.stockQty) : MAX_ITEM_QTY;
      existing.qty = Math.min(cap, existing.qty + updated.qty);
      changed = true;
    } else {
      merged.set(key, updated);
    }
  }

  if (changed) {
    cart = Array.from(merged.values());
    persistCart();
    notifySubscribers();
  }

  return getCart();
}

/**
 * Replace local cart snapshot cleanly after authoritative DB sync.
 */
export function replaceCartItems(nextItems) {
  const validated = [];
  const seen = new Set();
  for (const raw of Array.isArray(nextItems) ? nextItems : []) {
    const normalized = normalizeCartItem(raw, { requireQty: true });
    if (!normalized) continue;
    const key = String(normalized.id);
    if (!seen.has(key)) {
      seen.add(key);
      validated.push(normalized);
    }
  }
  cart = validated;
  persistCart();
  notifySubscribers();
  return getCart();
}

/**
 * Return a safe shallow copy of current cart items.
 */
export function getCart() {
  return cloneCartItems(cart);
}

/**
 * Count total units across all items in the cart.
 */
export function getCartUnitCount(cartItems = cart) {
  if (!Array.isArray(cartItems)) {
    return 0;
  }
  return cartItems.reduce((sum, item) => sum + item.qty, 0);
}

/**
 * Subscribe to cart updates. Returns an unsubscribe function.
 */
export function subscribeCart(listener) {
  if (typeof listener !== 'function') {
    return () => {};
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Add a product (1 or `incrementBy` units) to the cart, respecting stock limits when known.
 */
export function addToCart(product, incrementBy = 1) {
  if (Number.isInteger(product?.stockQty) && product.stockQty <= 0) {
    return getCart();
  }

  const normalized = normalizeCartItem(product, { requireQty: false });
  if (!normalized) {
    return getCart();
  }

  const step = Number.isInteger(incrementBy) && incrementBy > 0 ? incrementBy : 1;
  const maxCap =
    normalized.stockQty !== null ? Math.min(MAX_ITEM_QTY, normalized.stockQty) : MAX_ITEM_QTY;

  const existing = cart.find((item) => String(item.id) === String(normalized.id));
  if (existing) {
    existing.qty = Math.min(maxCap, existing.qty + step);
    existing.stockQty = normalized.stockQty;
    existing.basePricePoisha = normalized.basePricePoisha;
  } else {
    cart.push({ ...normalized, qty: Math.min(maxCap, step) });
  }

  persistCart();
  notifySubscribers();
  return getCart();
}

/**
 * Remove a product completely from the cart by UUID or legacy numeric ID.
 */
export function removeFromCart(id) {
  const validId = parseProductIdentifier(id);
  if (validId === null) {
    return getCart();
  }

  const nextCart = cart.filter((item) => String(item.id) !== String(validId));
  if (nextCart.length !== cart.length) {
    cart = nextCart;
    persistCart();
    notifySubscribers();
  }

  return getCart();
}

/**
 * Adjust a cart item's quantity by delta (e.g. +1 or -1).
 * Automatically removes the product if quantity reaches zero or below.
 */
export function updateQuantity(id, delta) {
  const validId = parseProductIdentifier(id);
  const numericDelta = Number(delta);
  if (validId === null || !Number.isInteger(numericDelta) || numericDelta === 0) {
    return getCart();
  }

  const existing = cart.find((item) => String(item.id) === String(validId));
  if (!existing) {
    return getCart();
  }

  const nextQty = existing.qty + numericDelta;
  if (nextQty <= 0) {
    return removeFromCart(validId);
  }

  const maxCap =
    existing.stockQty !== null ? Math.min(MAX_ITEM_QTY, existing.stockQty) : MAX_ITEM_QTY;
  existing.qty = Math.min(maxCap, nextQty);
  persistCart();
  notifySubscribers();
  return getCart();
}

/**
 * Remove all items from the cart and persist the empty state.
 */
export function clearCart() {
  cart = [];
  persistCart();
  notifySubscribers();
  return [];
}

/**
 * Legacy Phase 0 integer-cents total calculation preserved for backward compatibility.
 * Phase 2 UI uses `calculateEstimatedCartTotals` from `js/services/currency-service.js`.
 */
export function calculateTotal(cartItems = cart) {
  const safeItems = Array.isArray(cartItems) ? cartItems : [];

  const itemCount = safeItems.reduce((sum, item) => {
    const qty = Number.isInteger(item?.qty) && item.qty > 0 ? item.qty : 0;
    return sum + qty;
  }, 0);

  const subtotalCents = safeItems.reduce((sum, item) => {
    const qty = Number.isInteger(item?.qty) && item.qty > 0 ? item.qty : 0;
    const priceCents = Number.isInteger(item?.priceCents)
      ? item.priceCents
      : (toCents(item?.price) ?? 0);
    return sum + priceCents * qty;
  }, 0);

  const taxCents = Math.round(subtotalCents * SIMULATED_TAX_RATE);
  const shippingCents =
    subtotalCents === 0
      ? 0
      : subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
        ? 0
        : FLAT_SHIPPING_CENTS;
  const totalCents = subtotalCents + taxCents + shippingCents;

  const qualifiesForFreeShipping =
    subtotalCents > 0 && subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS;
  const amountToFreeShippingCents =
    subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
      ? 0
      : FREE_SHIPPING_THRESHOLD_CENTS - subtotalCents;

  return {
    itemCount,
    subtotalCents,
    taxCents,
    shippingCents,
    totalCents,
    subtotal: subtotalCents / 100,
    tax: taxCents / 100,
    shipping: shippingCents / 100,
    total: totalCents / 100,
    taxRate: SIMULATED_TAX_RATE,
    freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
    qualifiesForFreeShipping,
    amountToFreeShippingCents,
  };
}
