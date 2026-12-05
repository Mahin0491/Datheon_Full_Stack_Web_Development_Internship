import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildStorePageHref,
  centsToDollars,
  formatCategoryLabel,
  formatCurrency,
  parseValidProductId,
  PLACEHOLDER_IMAGE_PATH,
  sanitizeImageUrl,
  syncLocalConfigLinks,
  toCents,
} from '../js/utils.js';

test('toCents converts valid prices accurately to integer cents', () => {
  assert.equal(toCents(109.95), 10995);
  assert.equal(toCents(22.3), 2230);
  assert.equal(toCents('19.99'), 1999);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents(0), 0);
});

test('toCents rejects invalid or negative values', () => {
  assert.equal(toCents(-1), null);
  assert.equal(toCents(Number.NaN), null);
  assert.equal(toCents(Number.POSITIVE_INFINITY), null);
  assert.equal(toCents('abc'), null);
});

test('centsToDollars and formatCurrency format USD accurately', () => {
  assert.equal(centsToDollars(10995), 109.95);
  assert.equal(formatCurrency(10995), '$109.95');
  assert.equal(formatCurrency(2230), '$22.30');
  assert.equal(formatCurrency(0), '$0.00');
});

test('formatCategoryLabel maps FakeStoreAPI category names cleanly', () => {
  assert.equal(formatCategoryLabel('electronics'), 'Electronics');
  assert.equal(formatCategoryLabel('jewelery'), 'Jewelry');
  assert.equal(formatCategoryLabel("men's clothing"), "Men's Clothing");
  assert.equal(formatCategoryLabel("women's clothing"), "Women's Clothing");
});

test('sanitizeImageUrl allows safe URLs and blocks unsafe protocols', () => {
  assert.equal(
    sanitizeImageUrl('https://fakestoreapi.com/img/test.png'),
    'https://fakestoreapi.com/img/test.png'
  );
  assert.equal(sanitizeImageUrl('./assets/images/placeholder-product.svg'), './assets/images/placeholder-product.svg');
  assert.equal(sanitizeImageUrl('javascript:alert(1)'), PLACEHOLDER_IMAGE_PATH);
  assert.equal(sanitizeImageUrl('data:text/html,<script>alert(1)</script>'), PLACEHOLDER_IMAGE_PATH);
  assert.equal(sanitizeImageUrl('   '), PLACEHOLDER_IMAGE_PATH);
});

test('parseValidProductId validates positive integers only', () => {
  assert.equal(parseValidProductId(1), 1);
  assert.equal(parseValidProductId('42'), 42);
  assert.equal(parseValidProductId(0), null);
  assert.equal(parseValidProductId(-3), null);
  assert.equal(parseValidProductId(3.14), null);
  assert.equal(parseValidProductId('abc'), null);
});

test('buildStorePageHref and syncLocalConfigLinks preserve local_config=1 locally without leaking in production', () => {
  assert.equal(
    buildStorePageHref('product.html', 'slug=silk-scarf', { locationObj: { search: '' } }),
    './product.html?slug=silk-scarf'
  );
  assert.equal(
    buildStorePageHref('product.html', 'slug=silk-scarf', { locationObj: { search: '?local_config=1' } }),
    './product.html?slug=silk-scarf&local_config=1'
  );
  assert.equal(
    buildStorePageHref('auth.html', 'next=./admin.html', { hash: 'login', locationObj: { search: '?local_config=1' } }),
    './auth.html?next=.%2Fadmin.html&local_config=1#login'
  );

  const mockAnchors = [
    { href: './index.html', getAttribute: function () { return this.href; }, setAttribute: function (_, v) { this.href = v; } },
    { href: './auth.html?next=./admin.html#login', getAttribute: function () { return this.href; }, setAttribute: function (_, v) { this.href = v; } },
    { href: 'https://example.com', getAttribute: function () { return this.href; }, setAttribute: function (_, v) { this.href = v; } },
  ];
  const mockRoot = { querySelectorAll: () => mockAnchors };
  syncLocalConfigLinks(mockRoot, { locationObj: { search: '?local_config=1' } });
  assert.equal(mockAnchors[0].href, './index.html?local_config=1');
  assert.equal(mockAnchors[1].href, './auth.html?next=.%2Fadmin.html&local_config=1#login');
  assert.equal(mockAnchors[2].href, 'https://example.com');
});
