/**
 * Pure search, dynamic category filtering, and sorting utilities.
 * Supports both Phase 0 FakeStoreAPI items and Phase 2 Supabase UUID catalog records.
 * Never mutates the original fetched products array.
 */

export const CATEGORY_OPTIONS = Object.freeze([
  { key: 'all', label: 'All Products' },
  { key: 'electronics', label: 'Electronics' },
  { key: 'jewelery', label: 'Jewelry' },
  { key: 'clothing', label: 'Clothing' },
]);

const LEGACY_CATEGORY_ALIASES = Object.freeze({
  all: null,
  electronics: ['electronics'],
  jewelery: ['jewelery', 'jewelry'],
  jewelry: ['jewelery', 'jewelry'],
  clothing: ["men's clothing", "women's clothing", 'mens-clothing', 'womens-clothing'],
  'mens-clothing': ["men's clothing", 'mens-clothing'],
  'womens-clothing': ["women's clothing", 'womens-clothing'],
});

function compareProductIds(aId, bId) {
  if (typeof aId === 'number' && typeof bId === 'number') {
    return aId - bId;
  }
  return String(aId ?? '').localeCompare(String(bId ?? ''));
}

function getComparablePrice(product) {
  if (Number.isInteger(product?.basePricePoisha)) {
    return product.basePricePoisha;
  }
  return Number.isInteger(product?.priceCents) ? product.priceCents : 0;
}

/**
 * Determine if a product belongs to the selected UI category filter or dynamic category slug.
 */
export function matchesCategory(product, categoryKey = 'all') {
  if (!product || (typeof product.category !== 'string' && typeof product.categorySlug !== 'string')) {
    return false;
  }

  const normalizedKey = String(categoryKey || 'all').trim().toLowerCase();
  if (!normalizedKey || normalizedKey === 'all') {
    return true;
  }

  const candidates = [product.categorySlug, product.category, product.legacyCategorySlug]
    .filter((v) => typeof v === 'string' && v.trim())
    .map((v) => v.trim().toLowerCase());

  if (Object.hasOwn(LEGACY_CATEGORY_ALIASES, normalizedKey)) {
    const allowed = LEGACY_CATEGORY_ALIASES[normalizedKey];
    if (!allowed) {
      return true;
    }
    return candidates.some((c) => allowed.includes(c));
  }

  return candidates.includes(normalizedKey);
}

/**
 * Determine if a product title (or SKU when present) matches the user's search query.
 */
export function matchesSearch(product, query = '') {
  if (!product || typeof product.title !== 'string') {
    return false;
  }

  const normalizedQuery = String(query || '').trim().toLowerCase();
  if (!normalizedQuery) {
    return true;
  }

  if (product.title.toLowerCase().includes(normalizedQuery)) {
    return true;
  }

  if (typeof product.sku === 'string' && product.sku.toLowerCase().includes(normalizedQuery)) {
    return true;
  }

  return false;
}

/**
 * Return a new sorted copy of products according to the selected sort mode.
 */
export function sortProducts(products, sortKey = 'featured') {
  if (!Array.isArray(products)) {
    return [];
  }

  const copy = [...products];
  switch (sortKey) {
    case 'price-asc':
      return copy.sort(
        (a, b) => getComparablePrice(a) - getComparablePrice(b) || compareProductIds(a.id, b.id)
      );
    case 'price-desc':
      return copy.sort(
        (a, b) => getComparablePrice(b) - getComparablePrice(a) || compareProductIds(a.id, b.id)
      );
    case 'rating-desc':
      return copy.sort(
        (a, b) =>
          (b.rating?.rate ?? 0) - (a.rating?.rate ?? 0) ||
          (b.rating?.count ?? 0) - (a.rating?.count ?? 0) ||
          compareProductIds(a.id, b.id)
      );
    case 'newest':
      return copy.sort((a, b) => {
        const da = a.createdAt ? Date.parse(a.createdAt) : 0;
        const db = b.createdAt ? Date.parse(b.createdAt) : 0;
        if (db !== da) return db - da;
        return String(b.sku || b.id).localeCompare(String(a.sku || a.id));
      });
    case 'featured':
    default:
      return copy;
  }
}

/**
 * Combine category filtering, title/SKU search, and sorting without mutating source data.
 */
export function filterProducts(
  products,
  { category = 'all', query = '', sort = 'featured' } = {}
) {
  if (!Array.isArray(products) || products.length === 0) {
    return [];
  }

  const filtered = products.filter(
    (product) => matchesCategory(product, category) && matchesSearch(product, query)
  );

  return sortProducts(filtered, sort);
}

/**
 * Return a human-friendly label for an active filter category key.
 */
export function getCategoryFilterLabel(categoryKey = 'all', dynamicCategories = []) {
  const normalized = String(categoryKey || 'all').trim().toLowerCase();
  if (normalized === 'all') {
    return 'All Products';
  }
  const dynamicMatch = Array.isArray(dynamicCategories)
    ? dynamicCategories.find(
        (c) => c.slug === normalized || c.legacyApiSlug === normalized
      )
    : null;
  if (dynamicMatch) {
    return dynamicMatch.name;
  }
  const match = CATEGORY_OPTIONS.find((opt) => opt.key === normalized);
  return match ? match.label : normalized.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
