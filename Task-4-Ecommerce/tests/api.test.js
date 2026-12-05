import test from 'node:test';
import assert from 'node:assert/strict';

import { fetchProducts, normalizeProduct } from '../js/api.js';
import { PLACEHOLDER_IMAGE_PATH } from '../js/utils.js';

test('normalizeProduct sanitizes valid products and drops malformed records', () => {
  const valid = normalizeProduct({
    id: 5,
    title: '  Silver Dragon Bracelet  ',
    price: 695,
    category: 'Jewelery',
    description: 'Handcrafted bracelet.',
    image: 'https://fakestoreapi.com/img/bracelet.png',
    rating: { rate: 4.6, count: 400 },
  });

  assert.equal(valid.id, 5);
  assert.equal(valid.title, 'Silver Dragon Bracelet');
  assert.equal(valid.priceCents, 69500);
  assert.equal(valid.category, 'jewelery');
  assert.equal(valid.rating.rate, 4.6);
  assert.equal(valid.rating.count, 400);

  const unsafeImg = normalizeProduct({
    id: 6,
    title: 'Unsafe Image Test',
    price: 12.5,
    image: 'javascript:alert(1)',
  });
  assert.equal(unsafeImg.image, PLACEHOLDER_IMAGE_PATH);

  assert.equal(normalizeProduct({ id: -1, title: 'Bad', price: 10 }), null);
  assert.equal(normalizeProduct({ id: 1, title: '', price: 10 }), null);
  assert.equal(normalizeProduct(null), null);
});

test('fetchProducts normalizes valid FakeStoreAPI arrays and skips invalid entries', async () => {
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => [
      {
        id: 1,
        title: 'Backpack',
        price: 109.95,
        category: "men's clothing",
        description: 'Everyday pack.',
        image: 'https://fakestoreapi.com/img/pack.png',
        rating: { rate: 3.9, count: 120 },
      },
      { id: 'invalid', title: 'Broken', price: 10 },
    ],
  });

  const products = await fetchProducts({ fetchImpl: mockFetch });
  assert.equal(products.length, 1);
  assert.equal(products[0].id, 1);
  assert.equal(products[0].priceCents, 10995);
});

test('fetchProducts handles HTTP errors, bad JSON formats, and timeouts cleanly', async () => {
  await assert.rejects(
    () => fetchProducts({ fetchImpl: async () => ({ ok: false, status: 503 }) }),
    /HTTP 503/
  );

  await assert.rejects(
    () =>
      fetchProducts({
        fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ error: 'not array' }) }),
      }),
    /unexpected response format/i
  );

  const slowFetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  await assert.rejects(
    () => fetchProducts({ fetchImpl: slowFetch, timeoutMs: 25 }),
    /timed out/i
  );
});
