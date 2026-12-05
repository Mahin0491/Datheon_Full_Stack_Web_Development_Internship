import { DEFAULT_PRICING_RULES } from './services/currency-service.js';
import {
  formatCategoryLabel,
  parseValidProductId,
  parseValidUuid,
  PLACEHOLDER_IMAGE_PATH,
  sanitizeImageUrl,
  toCents,
} from './utils.js';

export const FAKESTORE_PRODUCTS_URL = 'https://fakestoreapi.com/products';
export const DEFAULT_API_TIMEOUT_MS = 10_000;

export const DEMO_CATEGORIES = Object.freeze([
  Object.freeze({
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Electronics',
    slug: 'electronics',
    legacyApiSlug: 'electronics',
    displayOrder: 1,
  }),
  Object.freeze({
    id: '00000000-0000-4000-8000-000000000002',
    name: 'Jewelry',
    slug: 'jewelry',
    legacyApiSlug: 'jewelery',
    displayOrder: 2,
  }),
  Object.freeze({
    id: '00000000-0000-4000-8000-000000000003',
    name: "Men's Clothing",
    slug: 'mens-clothing',
    legacyApiSlug: "men's clothing",
    displayOrder: 3,
  }),
  Object.freeze({
    id: '00000000-0000-4000-8000-000000000004',
    name: "Women's Clothing",
    slug: 'womens-clothing',
    legacyApiSlug: "women's clothing",
    displayOrder: 4,
  }),
]);

// Canonical UUID + BDT poisha + weight bridge matching supabase/seed/001_seed_catalog.sql
export const DEMO_CATALOG_BRIDGE = Object.freeze({
  1: {
    id: '00000000-0000-4000-8000-000000000101',
    sku: 'AB-DEMO-MC-001',
    slug: 'fjallraven-foldsack-no-1-backpack',
    categoryId: '00000000-0000-4000-8000-000000000003',
    categorySlug: 'mens-clothing',
    basePricePoisha: 485000,
    weightGrams: 650,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 18,
  },
  2: {
    id: '00000000-0000-4000-8000-000000000102',
    sku: 'AB-DEMO-MC-002',
    slug: 'mens-casual-premium-slim-fit-tshirt',
    categoryId: '00000000-0000-4000-8000-000000000003',
    categorySlug: 'mens-clothing',
    basePricePoisha: 115000,
    weightGrams: 260,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 35,
  },
  3: {
    id: '00000000-0000-4000-8000-000000000103',
    sku: 'AB-DEMO-MC-003',
    slug: 'mens-cotton-jacket',
    categoryId: '00000000-0000-4000-8000-000000000003',
    categorySlug: 'mens-clothing',
    basePricePoisha: 345000,
    weightGrams: 820,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 22,
  },
  4: {
    id: '00000000-0000-4000-8000-000000000104',
    sku: 'AB-DEMO-MC-004',
    slug: 'mens-casual-slim-fit-pullover',
    categoryId: '00000000-0000-4000-8000-000000000003',
    categorySlug: 'mens-clothing',
    basePricePoisha: 129000,
    weightGrams: 320,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 28,
  },
  5: {
    id: '00000000-0000-4000-8000-000000000105',
    sku: 'AB-DEMO-JW-005',
    slug: 'naga-gold-silver-dragon-bracelet',
    categoryId: '00000000-0000-4000-8000-000000000002',
    categorySlug: 'jewelry',
    basePricePoisha: 1250000,
    weightGrams: 180,
    isOversized: false,
    shippingClass: 'fragile',
    stockQty: 8,
  },
  6: {
    id: '00000000-0000-4000-8000-000000000106',
    sku: 'AB-DEMO-JW-006',
    slug: 'solid-gold-petite-micropave-band',
    categoryId: '00000000-0000-4000-8000-000000000002',
    categorySlug: 'jewelry',
    basePricePoisha: 890000,
    weightGrams: 120,
    isOversized: false,
    shippingClass: 'fragile',
    stockQty: 10,
  },
  7: {
    id: '00000000-0000-4000-8000-000000000107',
    sku: 'AB-DEMO-JW-007',
    slug: 'white-gold-plated-princess-ring',
    categoryId: '00000000-0000-4000-8000-000000000002',
    categorySlug: 'jewelry',
    basePricePoisha: 149000,
    weightGrams: 110,
    isOversized: false,
    shippingClass: 'fragile',
    stockQty: 25,
  },
  8: {
    id: '00000000-0000-4000-8000-000000000108',
    sku: 'AB-DEMO-JW-008',
    slug: 'rose-gold-plated-double-studs',
    categoryId: '00000000-0000-4000-8000-000000000002',
    categorySlug: 'jewelry',
    basePricePoisha: 95000,
    weightGrams: 100,
    isOversized: false,
    shippingClass: 'fragile',
    stockQty: 30,
  },
  9: {
    id: '00000000-0000-4000-8000-000000000109',
    sku: 'AB-DEMO-EL-009',
    slug: 'wd-2tb-elements-portable-hdd',
    categoryId: '00000000-0000-4000-8000-000000000001',
    categorySlug: 'electronics',
    basePricePoisha: 785000,
    weightGrams: 320,
    isOversized: false,
    shippingClass: 'fragile',
    stockQty: 15,
  },
  10: {
    id: '00000000-0000-4000-8000-000000000110',
    sku: 'AB-DEMO-EL-010',
    slug: 'sandisk-ssd-plus-1tb-internal',
    categoryId: '00000000-0000-4000-8000-000000000001',
    categorySlug: 'electronics',
    basePricePoisha: 895000,
    weightGrams: 180,
    isOversized: false,
    shippingClass: 'fragile',
    stockQty: 14,
  },
  11: {
    id: '00000000-0000-4000-8000-000000000111',
    sku: 'AB-DEMO-EL-011',
    slug: 'silicon-power-256gb-3d-nand-ssd',
    categoryId: '00000000-0000-4000-8000-000000000001',
    categorySlug: 'electronics',
    basePricePoisha: 315000,
    weightGrams: 160,
    isOversized: false,
    shippingClass: 'fragile',
    stockQty: 20,
  },
  12: {
    id: '00000000-0000-4000-8000-000000000112',
    sku: 'AB-DEMO-EL-012',
    slug: 'wd-4tb-gaming-portable-drive',
    categoryId: '00000000-0000-4000-8000-000000000001',
    categorySlug: 'electronics',
    basePricePoisha: 1320000,
    weightGrams: 380,
    isOversized: false,
    shippingClass: 'fragile',
    stockQty: 12,
  },
  13: {
    id: '00000000-0000-4000-8000-000000000113',
    sku: 'AB-DEMO-EL-013',
    slug: 'acer-sb220q-21-5-ips-monitor',
    categoryId: '00000000-0000-4000-8000-000000000001',
    categorySlug: 'electronics',
    basePricePoisha: 1650000,
    weightGrams: 3800,
    isOversized: true,
    shippingClass: 'oversized',
    stockQty: 9,
  },
  14: {
    id: '00000000-0000-4000-8000-000000000114',
    sku: 'AB-DEMO-EL-014',
    slug: 'samsung-49-curved-gaming-monitor',
    categoryId: '00000000-0000-4000-8000-000000000001',
    categorySlug: 'electronics',
    basePricePoisha: 9850000,
    weightGrams: 12500,
    isOversized: true,
    shippingClass: 'oversized',
    stockQty: 4,
  },
  15: {
    id: '00000000-0000-4000-8000-000000000115',
    sku: 'AB-DEMO-WC-015',
    slug: 'biylaclesen-womens-3in1-winter-coat',
    categoryId: '00000000-0000-4000-8000-000000000004',
    categorySlug: 'womens-clothing',
    basePricePoisha: 395000,
    weightGrams: 1100,
    isOversized: false,
    shippingClass: 'heavy',
    stockQty: 16,
  },
  16: {
    id: '00000000-0000-4000-8000-000000000116',
    sku: 'AB-DEMO-WC-016',
    slug: 'lock-and-love-womens-faux-moto-jacket',
    categoryId: '00000000-0000-4000-8000-000000000004',
    categorySlug: 'womens-clothing',
    basePricePoisha: 265000,
    weightGrams: 880,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 20,
  },
  17: {
    id: '00000000-0000-4000-8000-000000000117',
    sku: 'AB-DEMO-WC-017',
    slug: 'rain-jacket-women-windbreaker',
    categoryId: '00000000-0000-4000-8000-000000000004',
    categorySlug: 'womens-clothing',
    basePricePoisha: 289000,
    weightGrams: 460,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 24,
  },
  18: {
    id: '00000000-0000-4000-8000-000000000118',
    sku: 'AB-DEMO-WC-018',
    slug: 'mbj-womens-boat-neck-short-sleeve',
    categoryId: '00000000-0000-4000-8000-000000000004',
    categorySlug: 'womens-clothing',
    basePricePoisha: 89000,
    weightGrams: 220,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 40,
  },
  19: {
    id: '00000000-0000-4000-8000-000000000119',
    sku: 'AB-DEMO-WC-019',
    slug: 'opna-womens-moisture-wicking-tee',
    categoryId: '00000000-0000-4000-8000-000000000004',
    categorySlug: 'womens-clothing',
    basePricePoisha: 79000,
    weightGrams: 200,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 42,
  },
  20: {
    id: '00000000-0000-4000-8000-000000000120',
    sku: 'AB-DEMO-WC-020',
    slug: 'danvouy-womens-casual-cotton-tshirt',
    categoryId: '00000000-0000-4000-8000-000000000004',
    categorySlug: 'womens-clothing',
    basePricePoisha: 95000,
    weightGrams: 240,
    isOversized: false,
    shippingClass: 'standard',
    stockQty: 36,
  },
});

function buildSlugFallback(title, id) {
  const base = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return base || `product-${id}`;
}

/**
 * Normalize and validate a single raw product object from FakeStoreAPI.
 * Preserves Phase 0 contract (`tests/api.test.js`) cleanly.
 */
export function normalizeProduct(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const id = parseValidProductId(raw.id);
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const priceCents = toCents(raw.price);
  const category =
    typeof raw.category === 'string' && raw.category.trim()
      ? raw.category.trim().toLowerCase()
      : 'uncategorized';

  if (id === null || !title || priceCents === null) {
    return null;
  }

  const rawRate = Number(raw.rating?.rate);
  const rate = Number.isFinite(rawRate) ? Math.min(5, Math.max(0, Math.round(rawRate * 10) / 10)) : 0;

  const rawCount = Number(raw.rating?.count);
  const count = Number.isFinite(rawCount) && rawCount >= 0 ? Math.floor(rawCount) : 0;

  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim()
      : 'No description available for this item.';

  return Object.freeze({
    id,
    title: title.slice(0, 220),
    price: priceCents / 100,
    priceCents,
    category,
    description: description.slice(0, 1500),
    image: sanitizeImageUrl(raw.image),
    rating: Object.freeze({
      rate,
      count,
    }),
  });
}

/**
 * Enrich a FakeStoreAPI normalized product with canonical Phase 1.1 UUID, BDT poisha, and weight metadata.
 */
export function enrichDemoProduct(legacyProduct) {
  if (!legacyProduct) {
    return null;
  }
  const bridge = DEMO_CATALOG_BRIDGE[legacyProduct.id];
  const categorySlug =
    bridge?.categorySlug ||
    legacyProduct.category.replace(/'/g, '').replace(/[^a-z0-9]+/g, '-');
  const categoryName = formatCategoryLabel(legacyProduct.category);
  const basePricePoisha = bridge?.basePricePoisha ?? legacyProduct.priceCents * 120;
  const safeImage = sanitizeImageUrl(legacyProduct.image);

  return Object.freeze({
    id: bridge?.id || String(legacyProduct.id),
    legacyId: legacyProduct.id,
    sku: bridge?.sku || `AB-DEMO-${String(legacyProduct.id).padStart(3, '0')}`,
    slug: bridge?.slug || buildSlugFallback(legacyProduct.title, legacyProduct.id),
    title: legacyProduct.title,
    description: legacyProduct.description,
    baseCurrency: 'BDT',
    basePricePoisha,
    usdOverrideCents: null,
    priceCents: legacyProduct.priceCents,
    category: legacyProduct.category,
    categorySlug,
    categoryName,
    legacyCategorySlug: legacyProduct.category,
    weightGrams: bridge?.weightGrams ?? 500,
    isOversized: Boolean(bridge?.isOversized),
    shippingClass: bridge?.shippingClass ?? 'standard',
    stockQty: bridge?.stockQty ?? 20,
    lowStockThreshold: 5,
    isDemo: true,
    isActive: true,
    image: safeImage,
    images: Object.freeze([
      Object.freeze({
        imageUrl: safeImage,
        altText: legacyProduct.title,
        isPrimary: true,
        displayOrder: 0,
      }),
    ]),
    rating: legacyProduct.rating,
  });
}

/**
 * Normalize a Supabase PostgreSQL `products` row (joined with `categories` & `product_images`).
 */
export function normalizeSupabaseProduct(row) {
  if (!row || typeof row !== 'object') {
    return null;
  }

  const uuid = parseValidUuid(row.id);
  const title = typeof row.title === 'string' ? row.title.trim() : '';
  const basePricePoisha = Number.isInteger(row.base_price_poisha) ? row.base_price_poisha : null;

  if (!uuid || !title || basePricePoisha === null || basePricePoisha < 0) {
    return null;
  }

  const categoryObj = Array.isArray(row.categories) ? row.categories[0] : row.categories;
  const categoryName = categoryObj?.name || 'General';
  const categorySlug = categoryObj?.slug || 'general';
  const legacyCategorySlug = categoryObj?.legacy_api_slug || categorySlug;

  const rawImages = Array.isArray(row.product_images) ? [...row.product_images] : [];
  rawImages.sort(
    (a, b) =>
      Number(Boolean(b?.is_primary)) - Number(Boolean(a?.is_primary)) ||
      (a?.display_order ?? 0) - (b?.display_order ?? 0)
  );

  const images = rawImages
    .map((img, index) =>
      Object.freeze({
        imageUrl: sanitizeImageUrl(img?.image_url),
        altText: typeof img?.alt_text === 'string' && img.alt_text.trim() ? img.alt_text : title,
        isPrimary: Boolean(img?.is_primary) || index === 0,
        displayOrder: Number.isInteger(img?.display_order) ? img.display_order : index,
      })
    )
    .filter(Boolean);

  if (images.length === 0) {
    images.push(
      Object.freeze({
        imageUrl: PLACEHOLDER_IMAGE_PATH,
        altText: title,
        isPrimary: true,
        displayOrder: 0,
      })
    );
  }

  const rawRate = Number(row.rating_rate);
  const rate = Number.isFinite(rawRate) ? Math.min(5, Math.max(0, Math.round(rawRate * 10) / 10)) : 0;
  const count = Number.isInteger(row.rating_count) && row.rating_count >= 0 ? row.rating_count : 0;

  return Object.freeze({
    id: uuid,
    legacyId: parseValidProductId(row.legacy_fakestore_id),
    sku: typeof row.sku === 'string' ? row.sku : uuid.slice(0, 8).toUpperCase(),
    slug: typeof row.slug === 'string' && row.slug ? row.slug : buildSlugFallback(title, uuid),
    title: title.slice(0, 220),
    description:
      typeof row.description === 'string' && row.description.trim()
        ? row.description.trim().slice(0, 1500)
        : 'No description available for this item.',
    baseCurrency: 'BDT',
    basePricePoisha,
    compareAtBasePricePoisha:
      Number.isInteger(row.compare_at_base_price_poisha) &&
      row.compare_at_base_price_poisha > basePricePoisha
        ? row.compare_at_base_price_poisha
        : null,
    usdOverrideCents:
      Number.isInteger(row.usd_override_cents) && row.usd_override_cents >= 0
        ? row.usd_override_cents
        : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : null,
    category: legacyCategorySlug,
    categorySlug,
    categoryName,
    legacyCategorySlug,
    weightGrams: Number.isInteger(row.weight_grams) && row.weight_grams > 0 ? row.weight_grams : 500,
    isOversized: Boolean(row.is_oversized),
    shippingClass: row.shipping_class || 'standard',
    stockQty: Number.isInteger(row.stock_qty) && row.stock_qty >= 0 ? row.stock_qty : 0,
    lowStockThreshold: Number.isInteger(row.low_stock_threshold) ? row.low_stock_threshold : 5,
    isDemo: Boolean(row.is_demo),
    isActive: row.is_active !== false,
    image: images[0].imageUrl,
    images: Object.freeze(images),
    rating: Object.freeze({
      rate,
      count,
    }),
  });
}

/**
 * Fetch and normalize products from FakeStoreAPI with timeout and error handling.
 */
export async function fetchProducts({
  url = FAKESTORE_PRODUCTS_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_API_TIMEOUT_MS,
  signal,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.');
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Store API returned HTTP ${response.status}.`);
    }

    const payload = await response.json();
    if (!Array.isArray(payload)) {
      throw new Error('Store API returned an unexpected response format.');
    }

    const normalized = [];
    for (const item of payload) {
      const product = normalizeProduct(item);
      if (product) {
        normalized.push(product);
      }
    }

    return Object.freeze(normalized);
  } catch (error) {
    if (timedOut) {
      throw new Error('Request timed out while contacting catalog API. Please try again.');
    }
    if (error?.name === 'AbortError') {
      throw error;
    }
    if (error instanceof SyntaxError) {
      throw new Error('Unable to parse product catalog response.');
    }
    throw error instanceof Error ? error : new Error('Network error while loading products.');
  } finally {
    clearTimeout(timerId);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function fetchSupabaseCatalog(client) {
  const [catRes, prodRes, rateRes, settingsRes] = await Promise.all([
    client
      .from('categories')
      .select('id, name, slug, legacy_api_slug, display_order')
      .eq('is_active', true)
      .order('display_order', { ascending: true }),
    client
      .from('products')
      .select(
        `
        id, legacy_fakestore_id, sku, slug, title, description,
        base_currency, base_price_poisha, compare_at_base_price_poisha, usd_override_cents,
        weight_grams, is_oversized, shipping_class,
        stock_qty, low_stock_threshold, rating_rate, rating_count,
        is_demo, is_active, created_at,
        categories ( id, name, slug, legacy_api_slug ),
        product_images ( image_url, alt_text, is_primary, display_order )
      `
      )
      .eq('is_active', true)
      .order('created_at', { ascending: true })
      .order('sku', { ascending: true }),
    client
      .from('currency_rates')
      .select('bdt_per_unit')
      .eq('base_currency', 'BDT')
      .eq('target_currency', 'USD')
      .eq('is_active', true)
      .limit(1)
      .maybeSingle(),
    client
      .from('store_settings')
      .select('tax_rate_bps, international_tax_rate_bps, flat_shipping_poisha, free_shipping_threshold_poisha')
      .eq('key', 'default')
      .limit(1)
      .maybeSingle(),
  ]);

  if (catRes.error) throw new Error(catRes.error.message || 'Unable to load categories.');
  if (prodRes.error) throw new Error(prodRes.error.message || 'Unable to load products.');

  const categories = (catRes.data || []).map((c) =>
    Object.freeze({
      id: c.id,
      name: c.name,
      slug: c.slug,
      legacyApiSlug: c.legacy_api_slug || c.slug,
      displayOrder: c.display_order ?? 0,
    })
  );

  const products = (prodRes.data || []).map(normalizeSupabaseProduct).filter(Boolean);

  const pricingRules = {
    ...DEFAULT_PRICING_RULES,
    bdtPerUsd: rateRes.data?.bdt_per_unit ?? DEFAULT_PRICING_RULES.bdtPerUsd,
    domesticTaxRateBps:
      settingsRes.data?.tax_rate_bps ?? DEFAULT_PRICING_RULES.domesticTaxRateBps,
    internationalTaxRateBps:
      settingsRes.data?.international_tax_rate_bps ??
      DEFAULT_PRICING_RULES.internationalTaxRateBps,
  };

  return {
    source: 'supabase',
    categories: Object.freeze(categories),
    products: Object.freeze(products),
    pricingRules: Object.freeze(pricingRules),
  };
}

/**
 * Load catalog from Supabase when configured, or fall back cleanly to enriched demo catalog.
 */
export async function fetchCatalogData({
  supabaseClient = null,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_API_TIMEOUT_MS,
  signal,
} = {}) {
  if (supabaseClient) {
    return fetchSupabaseCatalog(supabaseClient);
  }

  const rawDemoProducts = await fetchProducts({ fetchImpl, timeoutMs, signal });
  const enriched = rawDemoProducts.map(enrichDemoProduct).filter(Boolean);

  return {
    source: 'demo-fallback',
    categories: DEMO_CATEGORIES,
    products: Object.freeze(enriched),
    pricingRules: DEFAULT_PRICING_RULES,
  };
}

/**
 * Resolve a single product by slug, UUID, or legacy FakeStoreAPI ID for product.html.
 */
export async function fetchProductDetail({
  slug = '',
  id = '',
  supabaseClient = null,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_API_TIMEOUT_MS,
} = {}) {
  const cleanSlug = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  const validUuid = parseValidUuid(id);
  const validLegacyId = parseValidProductId(id);

  if (supabaseClient) {
    let query = supabaseClient
      .from('products')
      .select(
        `
        id, legacy_fakestore_id, sku, slug, title, description,
        base_currency, base_price_poisha, compare_at_base_price_poisha, usd_override_cents,
        weight_grams, is_oversized, shipping_class,
        stock_qty, low_stock_threshold, rating_rate, rating_count,
        is_demo, is_active, created_at,
        categories ( id, name, slug, legacy_api_slug ),
        product_images ( image_url, alt_text, is_primary, display_order )
      `
      )
      .eq('is_active', true);

    if (cleanSlug) {
      query = query.eq('slug', cleanSlug);
    } else if (validUuid) {
      query = query.eq('id', validUuid);
    } else if (validLegacyId !== null) {
      query = query.eq('legacy_fakestore_id', validLegacyId);
    } else {
      return { product: null, source: 'supabase', pricingRules: DEFAULT_PRICING_RULES };
    }

    const [{ data, error }, rateRes] = await Promise.all([
      query.maybeSingle(),
      supabaseClient
        .from('currency_rates')
        .select('bdt_per_unit')
        .eq('base_currency', 'BDT')
        .eq('target_currency', 'USD')
        .eq('is_active', true)
        .limit(1)
        .maybeSingle(),
    ]);

    if (error) {
      throw new Error(error.message || 'Unable to load product details.');
    }

    return {
      product: data ? normalizeSupabaseProduct(data) : null,
      source: 'supabase',
      pricingRules: {
        ...DEFAULT_PRICING_RULES,
        bdtPerUsd: rateRes.data?.bdt_per_unit ?? DEFAULT_PRICING_RULES.bdtPerUsd,
      },
    };
  }

  const catalog = await fetchCatalogData({ fetchImpl, timeoutMs });
  const match = catalog.products.find(
    (p) =>
      (cleanSlug && p.slug === cleanSlug) ||
      (validUuid && p.id === validUuid) ||
      (validLegacyId !== null && p.legacyId === validLegacyId)
  );

  return {
    product: match || null,
    source: catalog.source,
    pricingRules: catalog.pricingRules,
  };
}
