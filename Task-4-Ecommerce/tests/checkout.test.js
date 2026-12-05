import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addToCart,
  calculateTotal,
  getCart,
  initCart,
  setCartStorage,
} from '../js/cart.js';
import {
  buildOrderSummary,
  generateMockOrderNumber,
  processSimulatedCheckout,
  SIMULATION_NOTICE,
} from '../js/checkout.js';
import { clearCart } from '../js/cart.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
}

test('generateMockOrderNumber produces deterministic AB-YYYYMMDD-NNNN format', () => {
  const fixedDate = new Date('2026-11-29T12:00:00Z');
  const orderNo = generateMockOrderNumber(fixedDate, () => 0.5);
  assert.equal(orderNo, 'AB-20261129-5500');
});

test('buildOrderSummary and processSimulatedCheckout reject an empty cart', () => {
  setCartStorage(createMemoryStorage());
  initCart();

  assert.throws(() => buildOrderSummary([], calculateTotal([])), /empty cart/i);
  assert.throws(
    () =>
      processSimulatedCheckout({
        items: getCart(),
        calculateTotalFn: calculateTotal,
        clearCartFn: clearCart,
      }),
    /empty cart/i
  );
});

test('processSimulatedCheckout returns receipt, includes simulation notice, and clears cart', () => {
  setCartStorage(createMemoryStorage());
  initCart();

  addToCart({
    id: 11,
    title: 'Silicon Power 256GB SSD',
    price: 109,
    category: 'electronics',
    image: 'https://fakestoreapi.com/img/ssd.png',
  });

  const receipt = processSimulatedCheckout({
    items: getCart(),
    calculateTotalFn: calculateTotal,
    clearCartFn: clearCart,
    now: new Date('2026-11-29T12:00:00Z'),
    randomFn: () => 0.25,
  });

  assert.equal(receipt.orderNumber, 'AB-20261129-3250');
  assert.equal(receipt.simulationNotice, SIMULATION_NOTICE);
  assert.equal(receipt.items.length, 1);
  assert.equal(receipt.totals.subtotalCents, 10900);
  assert.equal(receipt.totals.shippingCents, 0);
  assert.equal(receipt.totals.taxCents, 872);
  assert.equal(receipt.totals.totalCents, 11772);

  // Cart is cleared after simulated order confirmation
  assert.equal(getCart().length, 0);
});
