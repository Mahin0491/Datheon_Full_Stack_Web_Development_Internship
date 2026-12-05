import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  enrichDemoProduct,
  fetchCatalogData,
  normalizeProduct,
  normalizeSupabaseProduct,
} from '../js/api.js';
import {
  addToCart,
  getCart,
  initCart,
  reconcileCartWithCatalog,
  setCartStorage,
} from '../js/cart.js';
import { filterProducts, matchesCategory } from '../js/filters.js';
import {
  syncCartItemMutation,
  syncGuestCartWithDatabase,
} from '../js/services/cart-sync.js';
import {
  getSupabaseRuntime,
  isPrivilegedSecretKey,
  resetSupabaseRuntimeForTests,
  validatePublicSupabaseConfig,
} from '../js/services/supabase-client.js';

function createFakeJwt(role) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url');
  return `${header}.${payload}.signature`;
}

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

beforeEach(() => {
  resetSupabaseRuntimeForTests();
  setCartStorage(createMemoryStorage());
  initCart();
});

test('supabase-client blocks service_role and sb_secret_ keys and falls back when unconfigured', async () => {
  assert.equal(isPrivilegedSecretKey('sb_secret_abc123'), true);
  assert.equal(isPrivilegedSecretKey(createFakeJwt('service_role')), true);
  assert.equal(isPrivilegedSecretKey(createFakeJwt('anon')), false);
  assert.equal(isPrivilegedSecretKey('sb_publishable_demo_key'), false);

  const secretIssues = validatePublicSupabaseConfig({
    supabaseUrl: 'https://demo.supabase.co',
    supabasePublishableKey: createFakeJwt('service_role'),
  });
  assert.ok(secretIssues.some((msg) => msg.includes('SECURITY BLOCKED')));

  const validIssues = validatePublicSupabaseConfig({
    supabaseUrl: 'https://demo.supabase.co',
    supabasePublishableKey: createFakeJwt('anon'),
  });
  assert.deepEqual(validIssues, []);

  // Unconfigured -> safe demo-fallback
  const unconfigured = await getSupabaseRuntime({
    configOverride: {
      supabaseUrl: 'https://your-project-ref.supabase.co',
      supabasePublishableKey: 'your-supabase-publishable-or-anon-key',
      features: { enableSupabase: true },
    },
  });
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.mode, 'demo-fallback');
  assert.equal(unconfigured.client, null);

  // Configured with injected factory -> initializes supabase client
  const mockRuntime = await getSupabaseRuntime({
    configOverride: {
      supabaseUrl: 'https://demo.supabase.co',
      supabasePublishableKey: 'sb_publishable_public_key_123',
      features: { enableSupabase: true },
    },
    createClientFn: (url, key) => ({ mockUrl: url, mockKey: key }),
  });
  assert.equal(mockRuntime.configured, true);
  assert.equal(mockRuntime.mode, 'supabase');
  assert.equal(mockRuntime.client.mockUrl, 'https://demo.supabase.co');
});

test('normalizeSupabaseProduct and dynamic category filters work on UUID catalog rows', () => {
  const dbRow = {
    id: '00000000-0000-4000-8000-000000000103',
    legacy_fakestore_id: 3,
    sku: 'AB-DEMO-MC-003',
    slug: 'mens-cotton-jacket',
    title: '[Demo] Mens Cotton Utility Jacket',
    description: 'Brushed cotton outerwear.',
    base_currency: 'BDT',
    base_price_poisha: 345000,
    usd_override_cents: null,
    weight_grams: 820,
    is_oversized: false,
    shipping_class: 'standard',
    stock_qty: 22,
    low_stock_threshold: 5,
    rating_rate: 4.7,
    rating_count: 500,
    is_demo: true,
    is_active: true,
    categories: {
      id: '00000000-0000-4000-8000-000000000003',
      name: "Men's Clothing",
      slug: 'mens-clothing',
      legacy_api_slug: "men's clothing",
    },
    product_images: [
      { image_url: 'https://fakestoreapi.com/img/jacket.png', is_primary: true, display_order: 0 },
    ],
  };

  const normalized = normalizeSupabaseProduct(dbRow);
  assert.equal(normalized.id, '00000000-0000-4000-8000-000000000103');
  assert.equal(normalized.legacyId, 3);
  assert.equal(normalized.basePricePoisha, 345000);
  assert.equal(normalized.categorySlug, 'mens-clothing');

  assert.equal(matchesCategory(normalized, 'mens-clothing'), true);
  assert.equal(matchesCategory(normalized, 'clothing'), true);
  assert.equal(matchesCategory(normalized, 'electronics'), false);

  assert.equal(
    filterProducts([normalized], { category: 'mens-clothing', query: 'AB-DEMO-MC-003' }).length,
    1
  );
});

test('fetchCatalogData enriches FakeStoreAPI demo fallback with UUIDs and BDT pricing', async () => {
  const result = await fetchCatalogData({
    supabaseClient: null,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => [
        {
          id: 1,
          title: 'Fjallraven Backpack',
          price: 109.95,
          category: "men's clothing",
          description: 'Laptop pack',
          image: 'https://fakestoreapi.com/img/pack.png',
          rating: { rate: 3.9, count: 120 },
        },
      ],
    }),
  });

  assert.equal(result.source, 'demo-fallback');
  assert.equal(result.categories.length, 4);
  assert.equal(result.products.length, 1);
  assert.equal(result.products[0].id, '00000000-0000-4000-8000-000000000101');
  assert.equal(result.products[0].basePricePoisha, 485000);
  assert.equal(result.products[0].isDemo, true);
});

test('reconcileCartWithCatalog migrates legacy integer cart IDs to UUIDs & enforces stock', () => {
  const legacyProduct = normalizeProduct({
    id: 3,
    title: 'Mens Cotton Jacket',
    price: 55.99,
    category: "men's clothing",
    image: 'https://fakestoreapi.com/img/jacket.png',
    rating: { rate: 4.7, count: 500 },
  });
  const enriched = enrichDemoProduct(legacyProduct);

  // Add legacy numeric item
  addToCart(legacyProduct);
  addToCart(legacyProduct);
  assert.equal(getCart()[0].id, 3);
  assert.equal(getCart()[0].qty, 2);

  // Reconcile against enriched UUID catalog
  const reconciled = reconcileCartWithCatalog([enriched]);
  assert.equal(reconciled.length, 1);
  assert.equal(reconciled[0].id, '00000000-0000-4000-8000-000000000103');
  assert.equal(reconciled[0].basePricePoisha, 345000);
  assert.equal(reconciled[0].qty, 2);
});

test('cart-sync merges valid UUID guest items via RPC and skips legacy numeric IDs', async () => {
  const rpcCalls = [];
  const validUser = '11111111-1111-4111-8111-111111111111';
  const validProd = '00000000-0000-4000-8000-000000000103';

  const mockClient = {
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      return { error: null };
    },
    from: () => ({
      select: () => ({
        eq: async () => ({
          data: [
            {
              product_id: validProd,
              quantity: 3,
              products: {
                id: validProd,
                legacy_fakestore_id: 3,
                sku: 'AB-DEMO-MC-003',
                slug: 'mens-cotton-jacket',
                title: '[Demo] Mens Cotton Utility Jacket',
                description: 'Jacket',
                base_currency: 'BDT',
                base_price_poisha: 345000,
                weight_grams: 820,
                stock_qty: 22,
                is_active: true,
                categories: { name: "Men's Clothing", slug: 'mens-clothing' },
                product_images: [{ image_url: 'https://fakestoreapi.com/img/jacket.png', is_primary: true }],
              },
            },
          ],
          error: null,
        }),
      }),
      upsert: async () => ({ error: null }),
      delete: () => ({
        eq: () => ({
          eq: async () => ({ error: null }),
        }),
      }),
    }),
  };

  const merged = await syncGuestCartWithDatabase({
    client: mockClient,
    userId: validUser,
    guestItems: [
      { id: validProd, qty: 2 },
      { id: 3, qty: 5 }, // legacy numeric ID filtered before UUID RPC
    ],
  });

  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, 'sync_guest_cart_items');
  assert.deepEqual(rpcCalls[0].args.p_items, [{ product_id: validProd, quantity: 2 }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].qty, 3);

  const mutRes = await syncCartItemMutation({
    client: mockClient,
    userId: validUser,
    productId: validProd,
    quantity: 4,
  });
  assert.equal(mutRes.synced, true);
});

test('fetchCatalogData orders active Supabase products deterministically by created_at then sku', async () => {
  const productOrderCalls = [];
  const productEqCalls = [];

  const mockSupabaseClient = {
    from(table) {
      if (table === 'categories') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [
                  {
                    id: '11111111-1111-4111-8111-111111111111',
                    name: 'Electronics',
                    slug: 'electronics',
                    legacy_api_slug: 'electronics',
                    display_order: 1,
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === 'products') {
        const queryChain = {
          eq(column, value) {
            productEqCalls.push([column, value]);
            return queryChain;
          },
          order(column, options) {
            productOrderCalls.push({ column, options });
            if (productOrderCalls.length < 2) {
              return queryChain;
            }
            return Promise.resolve({
              data: [
                {
                  id: '22222222-2222-4222-8222-222222222222',
                  legacy_fakestore_id: 9,
                  sku: 'AB-DEMO-EL-009',
                  slug: 'demo-wd-2tb',
                  title: '[Demo] WD 2TB Drive',
                  description: 'Portable drive',
                  base_currency: 'BDT',
                  base_price_poisha: 768000,
                  usd_override_cents: 6400,
                  weight_grams: 250,
                  is_oversized: false,
                  shipping_class: 'standard',
                  stock_qty: 15,
                  low_stock_threshold: 5,
                  rating_rate: 4.5,
                  rating_count: 100,
                  is_demo: true,
                  is_active: true,
                  categories: {
                    id: '11111111-1111-4111-8111-111111111111',
                    name: 'Electronics',
                    slug: 'electronics',
                    legacy_api_slug: 'electronics',
                  },
                  product_images: [
                    {
                      image_url: './assets/products/prod-09.png',
                      alt_text: 'Drive',
                      is_primary: true,
                      display_order: 0,
                    },
                  ],
                },
              ],
              error: null,
            });
          },
        };
        return {
          select: () => queryChain,
        };
      }

      if (table === 'currency_rates') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: { bdt_per_unit: 120 }, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === 'store_settings') {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: async () => ({
                  data: {
                    tax_rate_bps: 0,
                    international_tax_rate_bps: 0,
                    flat_shipping_poisha: 12000,
                    free_shipping_threshold_poisha: 500000,
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }

      throw new Error(`Unexpected table queried: ${table}`);
    },
  };

  const result = await fetchCatalogData({ supabaseClient: mockSupabaseClient });
  assert.equal(result.source, 'supabase');
  assert.equal(result.products.length, 1);
  assert.deepEqual(productEqCalls, [['is_active', true]]);
  assert.deepEqual(productOrderCalls, [
    { column: 'created_at', options: { ascending: true } },
    { column: 'sku', options: { ascending: true } },
  ]);
});
