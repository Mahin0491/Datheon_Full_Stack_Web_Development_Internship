import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  ADMIN_ORDER_TRANSITIONS,
  adminFetchStoreSettings,
  adminUpdateDemoPaymentSettings,
  adminUploadProductImage,
  assertAdminSession,
  computeAdminDashboardMetrics,
  filterAdminOrders,
  formatAdminShippingRateSummary,
  getAllowedNextOrderStatuses,
  validateAdminProductInput,
} from '../js/services/admin-service.js';
import { validateProfileUpdateInput } from '../js/services/account-service.js';
import { findCartStockIssues } from '../js/services/checkout-service.js';
import {
  fetchCustomerOrdersWithDetails,
  formatCheckoutRpcError,
  isMissingMigration012Error,
} from '../js/services/demo-payment-service.js';
import { sortProducts } from '../js/filters.js';

const CAT_UUID = '00000000-0000-4000-8000-000000000001';
const PROD_UUID = '00000000-0000-4000-8000-000000000101';

test('formatCheckoutRpcError translates missing Migration 012 RPCs into helpful message', () => {
  const msg = formatCheckoutRpcError({
    code: 'PGRST202',
    message: 'Could not find the function public.create_order_atomic(...) in the schema cache',
  });
  assert.match(msg, /Migration 012/i);
  assert.match(msg, /cart has been preserved/i);

  const stockMsg = formatCheckoutRpcError({
    message: 'Insufficient stock for "Gaming Monitor" (available: 2, requested: 4).',
  });
  assert.match(stockMsg, /Insufficient stock/);

  const jwtMsg = formatCheckoutRpcError({ message: 'JWT expired' });
  assert.match(jwtMsg, /sign in again/i);
});

test('findCartStockIssues identifies out-of-stock, inactive, and exceeded quantity items', () => {
  const catalog = [
    { id: PROD_UUID, title: 'Backpack', stockQty: 3, isActive: true },
    { id: '00000000-0000-4000-8000-000000000102', title: 'Watch', stockQty: 0, isActive: true },
    { id: '00000000-0000-4000-8000-000000000103', title: 'Archived', stockQty: 9, isActive: false },
  ];

  assert.deepEqual(
    findCartStockIssues([{ id: PROD_UUID, title: 'Backpack', qty: 2 }], catalog),
    []
  );

  const issues = findCartStockIssues(
    [
      { id: PROD_UUID, title: 'Backpack', qty: 5 },
      { id: '00000000-0000-4000-8000-000000000102', title: 'Watch', qty: 1 },
      { id: '00000000-0000-4000-8000-000000000103', title: 'Archived', qty: 1 },
    ],
    catalog
  );

  assert.equal(issues.length, 3);
  assert.equal(issues[0].reason, 'exceeds_stock');
  assert.equal(issues[1].reason, 'out_of_stock');
  assert.equal(issues[2].reason, 'unavailable');
});

test('assertAdminSession strictly blocks unauthenticated, inactive, and non-admin customer roles', () => {
  assert.equal(assertAdminSession(null).authorized, false);
  assert.equal(
    assertAdminSession({ status: 'unauthenticated', user: null, profile: null }).code,
    'UNAUTHENTICATED'
  );
  assert.equal(
    assertAdminSession({
      status: 'authenticated',
      user: { id: 'u1' },
      profile: { role: 'customer', is_active: true },
    }).code,
    'FORBIDDEN_ROLE'
  );
  assert.equal(
    assertAdminSession({
      status: 'authenticated',
      user: { id: 'u2' },
      profile: { role: 'admin', is_active: false },
    }).code,
    'INACTIVE_ACCOUNT'
  );
  assert.equal(
    assertAdminSession({
      status: 'authenticated',
      user: { id: 'u3' },
      profile: { role: 'admin', is_active: true },
    }).authorized,
    true
  );
});

test('computeAdminDashboardMetrics calculates simulated revenue per currency and stock alerts accurately', () => {
  const metrics = computeAdminDashboardMetrics({
    orders: [
      { status: 'pending_payment', payment_method: 'online', payment_status: 'pending', currency: 'BDT', total_minor: 500000 },
      { status: 'confirmed', payment_method: 'cod', payment_status: 'unpaid', currency: 'BDT', total_minor: 350000 },
      { status: 'processing', payment_method: 'online', payment_status: 'paid', currency: 'BDT', total_minor: 150000 },
      { status: 'delivered', payment_method: 'online', payment_status: 'paid', currency: 'BDT', total_minor: 220000 },
      { status: 'shipped', payment_method: 'online', payment_status: 'paid', currency: 'USD', total_minor: 12500 },
      { status: 'cancelled', payment_method: 'online', payment_status: 'cancelled', currency: 'BDT', total_minor: 999999 },
    ],
    products: [
      { is_active: true, stock_qty: 25, low_stock_threshold: 5 },
      { is_active: true, stock_qty: 4, low_stock_threshold: 5 },
      { is_active: true, stock_qty: 0, low_stock_threshold: 5 },
      { is_active: false, stock_qty: 12, low_stock_threshold: 5 },
    ],
  });

  assert.equal(metrics.totalOrders, 6);
  assert.equal(metrics.pendingOrders, 1);
  assert.equal(metrics.confirmedOrders, 1);
  assert.equal(metrics.processingOrders, 1);
  assert.equal(metrics.shippedOrders, 1);
  assert.equal(metrics.deliveredOrders, 1);
  assert.equal(metrics.cancelledOrders, 1);
  assert.equal(metrics.uncollectedCodOrders, 1);
  assert.equal(metrics.collectedDemoValueMinor.BDT, 370000);
  assert.equal(metrics.collectedDemoValueMinor.USD, 12500);
  assert.equal(metrics.totalProducts, 4);
  assert.equal(metrics.activeProducts, 3);
  assert.equal(metrics.lowStockProducts, 1);
  assert.equal(metrics.outOfStockProducts, 1);
});

test('filterAdminOrders and order transition table enforce accurate state workflows', () => {
  const sampleOrders = [
    {
      order_number: 'AB-1001',
      status: 'confirmed',
      payment_method: 'cod',
      payment_channel: 'cod',
      payment_status: 'unpaid',
      profiles: { full_name: 'Nadia Rahman', email: 'nadia@example.com' },
      shipping_address_snapshot: { recipient_name: 'Nadia Rahman', phone: '+8801711000001' },
    },
    {
      order_number: 'AB-1002',
      status: 'processing',
      payment_method: 'online',
      payment_channel: 'bkash',
      payment_status: 'paid',
      profiles: { full_name: 'Karim Hasan', email: 'karim@example.com' },
      shipping_address_snapshot: { recipient_name: 'Karim Hasan', phone: '+8801811000002' },
    },
  ];

  assert.equal(filterAdminOrders(sampleOrders, { query: 'bkash' }).length, 0);
  assert.equal(filterAdminOrders(sampleOrders, { channel: 'bkash' }).length, 1);
  assert.equal(filterAdminOrders(sampleOrders, { channel: 'cod_uncollected' }).length, 1);
  assert.equal(filterAdminOrders(sampleOrders, { query: 'karim@example' }).length, 1);
  assert.equal(filterAdminOrders(sampleOrders, { status: 'confirmed' }).length, 1);

  assert.deepEqual(getAllowedNextOrderStatuses('confirmed'), ['processing', 'packed', 'cancelled']);
  assert.deepEqual(getAllowedNextOrderStatuses('shipped'), ['out_for_delivery', 'delivered']);
  assert.deepEqual(ADMIN_ORDER_TRANSITIONS.cancelled, []);
});

test('validateAdminProductInput blocks unsafe image URLs and validates pricing fields', () => {
  const badUrl = validateAdminProductInput({
    sku: 'AB-TEST-1',
    title: 'Test Product',
    slug: 'test-product',
    categoryId: CAT_UUID,
    basePricePoisha: 150000,
    weightGrams: 400,
    stockQty: 5,
    imageUrl: 'javascript:alert(1)',
  });
  assert.equal(badUrl.valid, false);

  const ok = validateAdminProductInput({
    sku: 'AB-TEST-1',
    title: 'Test Product',
    slug: 'test-product',
    categoryId: CAT_UUID,
    basePricePoisha: 150000,
    compareAtBasePricePoisha: 180000,
    weightGrams: 400,
    stockQty: 5,
    imageUrl: 'https://example.com/item.jpg',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.value.base_price_poisha, 150000);
  assert.equal(ok.value.compare_at_base_price_poisha, 180000);
});

test('adminUpdateDemoPaymentSettings never attempts to enable real online payments', async () => {
  let capturedUpdate = null;
  const mockClient = {
    from(table) {
      assert.equal(table, 'store_settings');
      return {
        update(payload) {
          capturedUpdate = payload;
          return {
            eq() {
              return {
                select() {
                  return {
                    async single() {
                      return { data: { key: 'default', ...payload, online_payment_enabled: false }, error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  const res = await adminUpdateDemoPaymentSettings({
    client: mockClient,
    codEnabled: true,
    demoPaymentsEnabled: false,
  });

  assert.deepEqual(Object.keys(capturedUpdate).sort(), ['cod_enabled', 'demo_payments_enabled']);
  assert.equal(res.online_payment_enabled, false);
});

test('adminUploadProductImage rejects disallowed MIME types and oversized images', async () => {
  await assert.rejects(
    () =>
      adminUploadProductImage({
        client: {},
        productId: PROD_UUID,
        file: { type: 'image/svg+xml', size: 1024 },
      }),
    /JPEG, PNG, and WebP/
  );
  await assert.rejects(
    () =>
      adminUploadProductImage({
        client: {},
        productId: PROD_UUID,
        file: { type: 'image/png', size: 6 * 1024 * 1024 },
      }),
    /5 MB/
  );
});

test('validateProfileUpdateInput enforces length constraints cleanly', () => {
  assert.equal(validateProfileUpdateInput({ fullName: 'A', phone: '' }).valid, false);
  assert.equal(validateProfileUpdateInput({ fullName: 'Ayesha', phone: '123' }).valid, false);
  assert.deepEqual(
    validateProfileUpdateInput({ fullName: '  Ayesha Rahman ', phone: '' }).value,
    { full_name: 'Ayesha Rahman', phone: null }
  );
});

test('sortProducts supports newest sorting deterministically by createdAt', () => {
  const sorted = sortProducts(
    [
      { id: '1', sku: 'A', createdAt: '2026-11-20T00:00:00Z' },
      { id: '2', sku: 'B', createdAt: '2026-11-28T00:00:00Z' },
      { id: '3', sku: 'C', createdAt: '2026-11-25T00:00:00Z' },
    ],
    'newest'
  );
  assert.deepEqual(sorted.map((x) => x.id), ['2', '3', '1']);
});

test('isMissingMigration012Error triggers only on missing Migration 012 artifacts', () => {
  assert.equal(
    isMissingMigration012Error({
      code: 'PGRST202',
      message: 'Could not find the function public.create_order_atomic(...) in the schema cache',
    }),
    true
  );
  assert.equal(
    isMissingMigration012Error({
      code: 'PGRST200',
      message: "Could not find a relationship between 'orders' and 'payment_transactions' in the schema cache",
    }),
    true
  );
  assert.equal(
    isMissingMigration012Error({
      code: 'PGRST202',
      message: 'Could not find some unrelated function',
    }),
    false
  );
  assert.equal(
    isMissingMigration012Error({
      code: '23505',
      message: 'duplicate key value violates unique constraint',
    }),
    false
  );
  assert.equal(
    formatCheckoutRpcError({ message: 'Shipping address not found or unauthorized.' }),
    'Shipping address not found or unauthorized.'
  );
});

test('fetchCustomerOrdersWithDetails gracefully falls back to 001-011 schema when payment_transactions is absent', async () => {
  const calls = [];
  const client = {
    from(table) {
      assert.equal(table, 'orders');
      return {
        select(sel) {
          calls.push(sel);
          return {
            eq() {
              return {
                async order() {
                  if (sel.includes('payment_transactions')) {
                    return {
                      data: null,
                      error: {
                        code: 'PGRST200',
                        message: "Could not find a relationship between 'orders' and 'payment_transactions' in the schema cache",
                      },
                    };
                  }
                  return {
                    data: [
                      {
                        id: CAT_UUID,
                        order_number: 'AB-LEGACY-0001',
                        status: 'confirmed',
                        payment_method: 'cod',
                        payment_status: 'unpaid',
                        currency: 'BDT',
                        total_minor: 200000,
                        order_status_history: [],
                        shipments: [],
                        payments: [{ id: PROD_UUID, method: 'cod', status: 'unpaid' }],
                      },
                    ],
                    error: null,
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  const rows = await fetchCustomerOrdersWithDetails({ client, userId: CAT_UUID });
  assert.equal(calls.length, 2);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].payment_channel, 'cod');
  assert.equal(rows[0]._migration012Pending, true);
});

test('adminUploadProductImage persists storage_path and throws if product_images insert fails', async () => {
  let capturedInsert = null;
  const okClient = {
    storage: {
      from(bucket) {
        assert.equal(bucket, 'product-images');
        return {
          async upload() {
            return { error: null };
          },
          getPublicUrl(path) {
            return { data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/product-images/${path}` } };
          },
        };
      },
    },
    from(table) {
      assert.equal(table, 'product_images');
      return {
        select() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    limit() {
                      return {
                        async maybeSingle() {
                          return { data: null, error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
        async insert(row) {
          capturedInsert = row;
          return { error: null };
        },
      };
    },
  };

  const url = await adminUploadProductImage({
    client: okClient,
    productId: PROD_UUID,
    file: { type: 'image/webp', size: 1024 },
    altText: 'Leather Bag',
  });
  assert.match(url, /^https:\/\/example\.supabase\.co/);
  assert.match(capturedInsert.storage_path, /^products\/00000000-0000-4000-8000-000000000101\/.*\.webp$/);

  const errClient = {
    ...okClient,
    from() {
      return {
        ...okClient.from('product_images'),
        async insert() {
          return { error: { message: 'RLS denied insert' } };
        },
      };
    },
  };
  await assert.rejects(
    () =>
      adminUploadProductImage({
        client: errClient,
        productId: PROD_UUID,
        file: { type: 'image/png', size: 1024 },
      }),
    /RLS denied insert/
  );
});

test('adminFetchStoreSettings orders shipping_rates by base_rate_minor and surfaces query errors', async () => {
  const orderCalls = [];
  const createClient = ({ shipRatesError = null } = {}) => ({
    from(table) {
      return {
        select() {
          if (table === 'store_settings') {
            return {
              eq() {
                return {
                  limit() {
                    return {
                      async maybeSingle() {
                        return { data: { key: 'default', cod_enabled: true, online_payment_enabled: false }, error: null };
                      },
                    };
                  },
                };
              },
            };
          }
          return {
            async order(col, opts) {
              orderCalls.push({ table, col, opts });
              if (table === 'shipping_rates' && shipRatesError) {
                return { data: null, error: shipRatesError };
              }
              const payloads = {
                shipping_zones: [{ id: CAT_UUID, code: 'BD-DHAKA', name: 'Dhaka Metro' }],
                shipping_methods: [{ id: PROD_UUID, name: 'Standard Domestic Courier' }],
                currency_rates: [{ target_currency: 'USD', bdt_per_unit: '120.0000' }],
                shipping_rates: [
                  {
                    zone_id: CAT_UUID,
                    method_id: PROD_UUID,
                    currency: 'BDT',
                    pricing_model: 'weight_tiered',
                    base_rate_minor: 6000,
                    handling_fee_minor: 0,
                    included_weight_grams: 1000,
                    weight_step_grams: 1000,
                    per_step_rate_minor: 2000,
                    oversized_surcharge_minor: 15000,
                    free_shipping_threshold_minor: 250000,
                    estimated_min_days: 1,
                    estimated_max_days: 3,
                  },
                ],
              };
              return { data: payloads[table] || [], error: null };
            },
          };
        },
      };
    },
  });

  const loaded = await adminFetchStoreSettings({ client: createClient() });
  const shipRateOrder = orderCalls.find((c) => c.table === 'shipping_rates');
  assert.deepEqual(shipRateOrder, {
    table: 'shipping_rates',
    col: 'base_rate_minor',
    opts: { ascending: true },
  });
  assert.equal(loaded.shippingRates.length, 1);
  assert.equal(loaded.shippingRates[0].base_rate_minor, 6000);

  await assert.rejects(
    () =>
      adminFetchStoreSettings({
        client: createClient({
          shipRatesError: { code: '42703', message: 'column shipping_rates.base_fee_minor does not exist' },
        }),
      }),
    /column shipping_rates\.base_fee_minor does not exist/
  );
});

test('formatAdminShippingRateSummary formats domestic 1000g, international 500g, and flat rates without assuming /kg', () => {
  const zones = [
    { id: CAT_UUID, code: 'BD-DHAKA', name: 'Dhaka Metro' },
    { id: '00000000-0000-4000-8000-000000000002', code: 'INTL-SA', name: 'International Air: South Asia' },
  ];
  const methods = [
    { id: PROD_UUID, name: 'Standard Domestic Courier' },
    { id: '00000000-0000-4000-8000-000000000102', name: 'International Air Standard' },
  ];

  const domesticText = formatAdminShippingRateSummary(
    {
      zone_id: CAT_UUID,
      method_id: PROD_UUID,
      currency: 'BDT',
      pricing_model: 'weight_tiered',
      base_rate_minor: 6000,
      handling_fee_minor: 0,
      included_weight_grams: 1000,
      weight_step_grams: 1000,
      per_step_rate_minor: 2000,
      oversized_surcharge_minor: 15000,
      free_shipping_threshold_minor: 250000,
      estimated_min_days: 1,
      estimated_max_days: 3,
      is_active: true,
    },
    { zones, methods }
  );
  assert.match(domesticText, /Dhaka Metro · Standard Domestic Courier: Base ৳60\.00 \(up to 1000g\) \+ ৳20\.00 per 1000g step/);
  assert.match(domesticText, /Oversized \+৳150\.00/);
  assert.match(domesticText, /Free ≥ ৳2,500\.00/);
  assert.match(domesticText, /1–3d/);
  assert.equal(domesticText.includes('/kg'), false);

  const intlText = formatAdminShippingRateSummary(
    {
      zone_id: '00000000-0000-4000-8000-000000000002',
      method_id: '00000000-0000-4000-8000-000000000102',
      currency: 'USD',
      pricing_model: 'weight_tiered',
      base_rate_minor: 1800,
      handling_fee_minor: 200,
      included_weight_grams: 500,
      weight_step_grams: 500,
      per_step_rate_minor: 450,
      oversized_surcharge_minor: 1200,
      free_shipping_threshold_minor: null,
      estimated_min_days: 5,
      estimated_max_days: 9,
      is_active: true,
    },
    { zones, methods }
  );
  assert.match(intlText, /International Air: South Asia · International Air Standard: Base \$18\.00 \+ \$2\.00 handling \(up to 500g\) \+ \$4\.50 per 500g step/);
  assert.equal(intlText.includes('/kg'), false);

  const flatText = formatAdminShippingRateSummary({
    currency: 'BDT',
    pricing_model: 'flat',
    base_rate_minor: 10000,
    per_step_rate_minor: 0,
    is_active: false,
  });
  assert.equal(flatText, 'Rate: Base ৳100.00 (Flat rate) · Inactive');
});

test('admin frontend modules contain zero obsolete base_fee_minor or per_kg_fee_minor column references', () => {
  const adminServiceSrc = fs.readFileSync(new URL('../js/services/admin-service.js', import.meta.url), 'utf8');
  const adminPageSrc = fs.readFileSync(new URL('../js/admin-page.js', import.meta.url), 'utf8');

  assert.equal(/base_fee_minor|per_kg_fee_minor/.test(adminServiceSrc), false);
  assert.equal(/base_fee_minor|per_kg_fee_minor/.test(adminPageSrc), false);
  assert.match(adminServiceSrc, /\.order\('base_rate_minor',\s*\{\s*ascending:\s*true\s*\}\)/);
  assert.match(adminPageSrc, /formatAdminShippingRateSummary/);
});


