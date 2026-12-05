import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  addToCart,
  calculateTotal,
  CART_STORAGE_KEY,
  clearCart,
  FLAT_SHIPPING_CENTS,
  FREE_SHIPPING_THRESHOLD_CENTS,
  getCart,
  getCartUnitCount,
  initCart,
  removeFromCart,
  setCartStorage,
  updateQuantity,
} from '../js/cart.js';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

const JACKET = {
  id: 3,
  title: 'Mens Cotton Jacket',
  price: 55.99,
  category: "men's clothing",
  image: 'https://fakestoreapi.com/img/jacket.png',
};

const TSHIRT = {
  id: 2,
  title: 'Mens Casual Premium Slim Fit T-Shirts',
  price: 22.3,
  category: "men's clothing",
  image: 'https://fakestoreapi.com/img/tshirt.png',
};

beforeEach(() => {
  setCartStorage(createMemoryStorage());
  initCart();
});

test('addToCart adds items and increments qty when adding same product multiple times', () => {
  addToCart(JACKET);
  assert.equal(getCart().length, 1);
  assert.equal(getCart()[0].qty, 1);

  addToCart(JACKET);
  addToCart(TSHIRT);

  const items = getCart();
  assert.equal(items.length, 2);
  assert.equal(items.find((i) => i.id === 3).qty, 2);
  assert.equal(items.find((i) => i.id === 2).qty, 1);
  assert.equal(getCartUnitCount(), 3);
});

test('updateQuantity adjusts units and removes product automatically at zero', () => {
  addToCart(JACKET);
  updateQuantity(JACKET.id, 2);
  assert.equal(getCart()[0].qty, 3);

  updateQuantity(JACKET.id, -2);
  assert.equal(getCart()[0].qty, 1);

  updateQuantity(JACKET.id, -1);
  assert.equal(getCart().length, 0);
  assert.equal(getCartUnitCount(), 0);
});

test('removeFromCart removes only the specified product ID', () => {
  addToCart(JACKET);
  addToCart(TSHIRT);
  removeFromCart(JACKET.id);

  assert.equal(getCart().length, 1);
  assert.equal(getCart()[0].id, TSHIRT.id);
});

test('calculateTotal avoids floating-point drift and enforces 8% tax + shipping threshold', () => {
  // Empty cart -> $0.00 subtotal, $0.00 tax, $0.00 shipping
  const emptyTotals = calculateTotal([]);
  assert.equal(emptyTotals.subtotalCents, 0);
  assert.equal(emptyTotals.taxCents, 0);
  assert.equal(emptyTotals.shippingCents, 0);
  assert.equal(emptyTotals.totalCents, 0);

  // Below $100 threshold: 1x $55.99 = 5599 cents
  // Tax = Math.round(5599 * 0.08) = Math.round(447.92) = 448 cents
  // Shipping = 799 cents ($7.99)
  addToCart(JACKET);
  const underThreshold = calculateTotal();
  assert.equal(underThreshold.itemCount, 1);
  assert.equal(underThreshold.subtotalCents, 5599);
  assert.equal(underThreshold.taxCents, 448);
  assert.equal(underThreshold.shippingCents, FLAT_SHIPPING_CENTS);
  assert.equal(underThreshold.totalCents, 5599 + 448 + FLAT_SHIPPING_CENTS);
  assert.equal(underThreshold.qualifiesForFreeShipping, false);
  assert.equal(underThreshold.amountToFreeShippingCents, FREE_SHIPPING_THRESHOLD_CENTS - 5599);

  // Above $100 threshold: 2x $55.99 = 11198 cents -> Free shipping
  addToCart(JACKET);
  const overThreshold = calculateTotal();
  assert.equal(overThreshold.itemCount, 2);
  assert.equal(overThreshold.subtotalCents, 11198);
  assert.equal(overThreshold.taxCents, Math.round(11198 * 0.08));
  assert.equal(overThreshold.shippingCents, 0);
  assert.equal(overThreshold.qualifiesForFreeShipping, true);
  assert.equal(overThreshold.amountToFreeShippingCents, 0);
});

test('LocalStorage persists cart state across simulated reload', () => {
  const storage = createMemoryStorage();
  setCartStorage(storage);
  initCart();

  addToCart(JACKET);
  addToCart(TSHIRT);
  updateQuantity(TSHIRT.id, 1);

  // Simulate fresh boot reading the same storage
  const restored = initCart();
  assert.equal(restored.recoveredFromCorruption, false);
  assert.equal(restored.items.length, 2);
  assert.equal(getCartUnitCount(), 3);
  assert.equal(getCart().find((i) => i.id === TSHIRT.id).qty, 2);
});

test('initCart recovers gracefully from corrupted JSON and malformed entries', () => {
  // Case 1: unparseable JSON
  const badJsonStorage = createMemoryStorage({
    [CART_STORAGE_KEY]: '{not-valid-json',
  });
  setCartStorage(badJsonStorage);
  const res1 = initCart();
  assert.equal(res1.recoveredFromCorruption, true);
  assert.deepEqual(res1.items, []);

  // Case 2: mixed valid/invalid/duplicate/unsafe items
  const mixedStorage = createMemoryStorage({
    [CART_STORAGE_KEY]: JSON.stringify({
      version: 1,
      items: [
        { id: 3, title: 'Valid Jacket', price: 55.99, qty: 2, image: 'javascript:alert(1)' },
        { id: 3, title: 'Duplicate Jacket', price: 55.99, qty: 1 },
        { id: -5, title: 'Negative ID', price: 10, qty: 1 },
        { id: 9, title: 'Zero Qty', price: 10, qty: 0 },
        { id: 10, title: 'Bad Price', price: -20, qty: 1 },
      ],
    }),
  });
  setCartStorage(mixedStorage);
  const res2 = initCart();
  assert.equal(res2.recoveredFromCorruption, true);
  assert.equal(res2.items.length, 1);
  assert.equal(res2.items[0].id, 3);
  assert.equal(res2.items[0].qty, 3);
  assert.equal(res2.items[0].image, './assets/images/placeholder-product.svg');
});

test('clearCart empties cart and persists empty snapshot', () => {
  addToCart(JACKET);
  assert.equal(getCartUnitCount(), 1);
  clearCart();
  assert.equal(getCart().length, 0);
  assert.equal(getCartUnitCount(), 0);
});
