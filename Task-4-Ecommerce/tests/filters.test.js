import test from 'node:test';
import assert from 'node:assert/strict';

import {
  filterProducts,
  matchesCategory,
  matchesSearch,
  sortProducts,
} from '../js/filters.js';

const SAMPLE_PRODUCTS = Object.freeze([
  Object.freeze({
    id: 1,
    title: 'Mens Cotton Jacket',
    price: 55.99,
    priceCents: 5599,
    category: "men's clothing",
    rating: Object.freeze({ rate: 4.7, count: 500 }),
  }),
  Object.freeze({
    id: 2,
    title: 'BIYLACLESEN Women 3-in-1 Snowboard Jacket',
    price: 56.99,
    priceCents: 5699,
    category: "women's clothing",
    rating: Object.freeze({ rate: 2.6, count: 235 }),
  }),
  Object.freeze({
    id: 3,
    title: 'Solid Gold Petite Micropave Ring',
    price: 168.0,
    priceCents: 16800,
    category: 'jewelery',
    rating: Object.freeze({ rate: 3.9, count: 70 }),
  }),
  Object.freeze({
    id: 4,
    title: 'Jacketed Portable SSD Drive 1TB',
    price: 109.0,
    priceCents: 10900,
    category: 'electronics',
    rating: Object.freeze({ rate: 4.8, count: 319 }),
  }),
]);

test('matchesCategory maps all four required storefront filters accurately', () => {
  assert.equal(filterProducts(SAMPLE_PRODUCTS, { category: 'all' }).length, 4);
  assert.deepEqual(
    filterProducts(SAMPLE_PRODUCTS, { category: 'electronics' }).map((p) => p.id),
    [4]
  );
  assert.deepEqual(
    filterProducts(SAMPLE_PRODUCTS, { category: 'jewelery' }).map((p) => p.id),
    [3]
  );
  assert.deepEqual(
    filterProducts(SAMPLE_PRODUCTS, { category: 'clothing' }).map((p) => p.id),
    [1, 2]
  );
  assert.equal(matchesCategory(SAMPLE_PRODUCTS[0], 'clothing'), true);
  assert.equal(matchesCategory(SAMPLE_PRODUCTS[1], 'clothing'), true);
});

test('matchesSearch performs case-insensitive title matching', () => {
  assert.equal(matchesSearch(SAMPLE_PRODUCTS[0], 'jacket'), true);
  assert.equal(matchesSearch(SAMPLE_PRODUCTS[0], '  COTTON  '), true);
  assert.equal(matchesSearch(SAMPLE_PRODUCTS[2], 'jacket'), false);
});

test('search and category filtering compose together accurately', () => {
  const clothingJackets = filterProducts(SAMPLE_PRODUCTS, {
    category: 'clothing',
    query: 'jacket',
  });
  assert.deepEqual(
    clothingJackets.map((p) => p.id),
    [1, 2]
  );

  const electronicsJackets = filterProducts(SAMPLE_PRODUCTS, {
    category: 'electronics',
    query: 'jacket',
  });
  assert.deepEqual(
    electronicsJackets.map((p) => p.id),
    [4]
  );

  const emptyJewelryMatch = filterProducts(SAMPLE_PRODUCTS, {
    category: 'jewelery',
    query: 'jacket',
  });
  assert.deepEqual(emptyJewelryMatch, []);
});

test('sortProducts returns a new sorted array without mutating original array', () => {
  const snapshotOrder = SAMPLE_PRODUCTS.map((p) => p.id);

  const asc = sortProducts(SAMPLE_PRODUCTS, 'price-asc');
  assert.deepEqual(asc.map((p) => p.id), [1, 2, 4, 3]);

  const desc = sortProducts(SAMPLE_PRODUCTS, 'price-desc');
  assert.deepEqual(desc.map((p) => p.id), [3, 4, 2, 1]);

  const topRated = sortProducts(SAMPLE_PRODUCTS, 'rating-desc');
  assert.deepEqual(topRated.map((p) => p.id), [4, 1, 3, 2]);

  assert.deepEqual(SAMPLE_PRODUCTS.map((p) => p.id), snapshotOrder);
});
