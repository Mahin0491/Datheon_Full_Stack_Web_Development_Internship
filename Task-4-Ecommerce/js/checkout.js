/**
 * Simulated checkout workflow for AromaByte.
 * Strictly demo-only: generates mock order confirmations without collecting payment data.
 */

export const SIMULATION_NOTICE = 'Simulation Mode — No Real Money Transferred.';

/**
 * Generate a unique readable mock order identifier (e.g. AB-20261129-4812).
 */
export function generateMockOrderNumber(now = new Date(), randomFn = Math.random) {
  const dateObj = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const year = dateObj.getUTCFullYear();
  const month = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getUTCDate()).padStart(2, '0');

  let suffixNumber;
  if (randomFn === Math.random && globalThis.crypto?.getRandomValues) {
    const array = new Uint32Array(1);
    globalThis.crypto.getRandomValues(array);
    suffixNumber = 1000 + (array[0] % 9000);
  } else {
    const raw = Number(randomFn());
    const bounded = Number.isFinite(raw) ? Math.min(0.999999, Math.max(0, raw)) : 0;
    suffixNumber = 1000 + Math.floor(bounded * 9000);
  }

  return `AB-${year}${month}${day}-${suffixNumber}`;
}

/**
 * Validate that cart items are non-empty and build an immutable order summary snapshot.
 */
export function buildOrderSummary(cartItems, totals) {
  if (!Array.isArray(cartItems) || cartItems.length === 0 || !totals || totals.itemCount <= 0) {
    throw new Error('Cannot proceed to checkout with an empty cart.');
  }

  const lineItems = cartItems.map((item) => ({
    id: item.id,
    title: item.title,
    qty: item.qty,
    priceCents: item.priceCents,
    lineTotalCents: item.priceCents * item.qty,
  }));

  return Object.freeze({
    simulationNotice: SIMULATION_NOTICE,
    items: Object.freeze(lineItems),
    totals: Object.freeze({ ...totals }),
  });
}

/**
 * Execute simulated checkout: validate non-empty cart, build receipt, and clear cart.
 */
export function processSimulatedCheckout({
  items,
  calculateTotalFn,
  clearCartFn,
  now = new Date(),
  randomFn = Math.random,
} = {}) {
  if (typeof calculateTotalFn !== 'function') {
    throw new Error('Checkout requires a calculateTotal function.');
  }
  if (typeof clearCartFn !== 'function') {
    throw new Error('Checkout requires a clearCart function.');
  }

  const totals = calculateTotalFn(items);
  const summary = buildOrderSummary(items, totals);
  const orderNumber = generateMockOrderNumber(now, randomFn);

  clearCartFn();

  return Object.freeze({
    orderNumber,
    createdAt: (now instanceof Date ? now : new Date()).toISOString(),
    simulationNotice: SIMULATION_NOTICE,
    items: summary.items,
    totals: summary.totals,
  });
}
