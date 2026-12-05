import { fetchCatalogData } from './api.js';
import {
  addToCart,
  getCart,
  initCart,
  reconcileCartWithCatalog,
  replaceCartItems,
  subscribeCart,
} from './cart.js';
import { filterProducts, getCategoryFilterLabel } from './filters.js';
import {
  clearDatabaseCart,
  syncCartItemMutation,
  syncGuestCartWithDatabase,
} from './services/cart-sync.js';
import { detectVisitorContext } from './services/geo-service.js';
import { initSessionManager, subscribeSession } from './services/session-manager.js';
import { getSupabaseRuntime } from './services/supabase-client.js';
import { fetchWishlistProductIds, toggleWishlistItem } from './services/wishlist-service.js';
import {
  attachImageFallback,
  createRatingBlock,
  createStockBadge,
  EMPTY_SEARCH_SVG_ELEMENTS,
  ERROR_SVG_ELEMENTS,
} from './ui/dom.js';
import { createStoreShell } from './ui/shell.js';
import { buildStorePageHref, createSvgIcon, parseProductIdentifier } from './utils.js';

const state = {
  products: [],
  categories: [],
  wishlistIds: new Set(),
  catalogSource: 'demo-fallback',
  supabaseClient: null,
  authUser: null,
  filters: {
    category: 'all',
    query: '',
    sort: 'featured',
  },
  isLoading: true,
  error: null,
  activeQuickViewProductId: null,
  isInitialized: false,
};

let dom = {};
let shell = null;
let fetchController = null;
let sessionUnsubscribe = null;
let sessionSyncToken = 0;
const buttonFeedbackTimers = new WeakMap();

async function syncAuthenticatedCart() {
  if (!state.supabaseClient || !state.authUser) return;
  const currentSyncToken = ++sessionSyncToken;
  try {
    const dbItems = await syncGuestCartWithDatabase({
      client: state.supabaseClient,
      userId: state.authUser.id,
      guestItems: getCart(),
    });
    if (currentSyncToken !== sessionSyncToken || !state.authUser) return;
    if (Array.isArray(dbItems) && dbItems.length > 0) {
      replaceCartItems(dbItems);
    }
  } catch {
    // Keep local cart available even if sync encounters transient error
  }
}

async function syncAuthenticatedWishlist() {
  if (!state.supabaseClient || !state.authUser) {
    state.wishlistIds = new Set();
    return;
  }
  try {
    state.wishlistIds = await fetchWishlistProductIds({
      client: state.supabaseClient,
      userId: state.authUser.id,
    });
  } catch {
    // Keep existing wishlist heart display safely
  }
}

function queryDomElements() {
  return {
    searchForm: document.getElementById('search-form'),
    searchInput: document.getElementById('search-input'),
    searchClearBtn: document.getElementById('search-clear-btn'),
    heroProductCount: document.getElementById('hero-product-count'),
    heroCurrencyMetric: document.getElementById('hero-currency-metric'),
    heroShippingMetric: document.getElementById('hero-shipping-metric'),
    catalogSourcePill: document.getElementById('catalog-source-pill'),
    categoryShowcase: document.getElementById('category-showcase'),
    newArrivalsSection: document.getElementById('new-arrivals-section'),
    newArrivalsGrid: document.getElementById('new-arrivals-grid'),
    topRatedSection: document.getElementById('top-rated-section'),
    topRatedGrid: document.getElementById('top-rated-grid'),
    categoryFilters: document.getElementById('category-filters'),
    sortSelect: document.getElementById('sort-select'),
    resultsCount: document.getElementById('results-count'),
    activeFilterBar: document.getElementById('active-filter-bar'),
    activeFilterSummary: document.getElementById('active-filter-summary'),
    resetFiltersBtn: document.getElementById('reset-filters-btn'),
    loadingGrid: document.getElementById('loading-grid'),
    catalogState: document.getElementById('catalog-state'),
    catalogStateIcon: document.getElementById('catalog-state-icon'),
    catalogStateTitle: document.getElementById('catalog-state-title'),
    catalogStateMessage: document.getElementById('catalog-state-message'),
    catalogStateAction: document.getElementById('catalog-state-action'),
    productGrid: document.getElementById('product-grid'),

    // Quick-view modal
    productModalImage: document.getElementById('product-modal-image'),
    productModalCategory: document.getElementById('product-modal-category'),
    productModalStock: document.getElementById('product-modal-stock'),
    productModalTitle: document.getElementById('product-modal-title'),
    productModalRating: document.getElementById('product-modal-rating'),
    productModalPrice: document.getElementById('product-modal-price'),
    productModalDescription: document.getElementById('product-modal-description'),
    productModalAddBtn: document.getElementById('product-modal-add-btn'),
    productModalDetailLink: document.getElementById('product-modal-detail-link'),
  };
}

function readInitialFiltersFromUrl() {
  try {
    const params = new URLSearchParams(globalThis.location?.search || '');
    const cat = params.get('category');
    const q = params.get('q');
    const sort = params.get('sort');
    if (cat) state.filters.category = cat.trim().toLowerCase();
    if (q) {
      state.filters.query = q;
      if (dom.searchInput) dom.searchInput.value = q;
      if (dom.searchClearBtn) dom.searchClearBtn.hidden = q.trim().length === 0;
    }
    if (sort && ['featured', 'newest', 'price-asc', 'price-desc', 'rating-desc'].includes(sort)) {
      state.filters.sort = sort;
      if (dom.sortSelect) dom.sortSelect.value = sort;
    }
  } catch {
    // Ignore malformed URL parameters
  }
}

function syncFilterUrlState() {
  try {
    const url = new URL(globalThis.location.href);
    if (state.filters.category && state.filters.category !== 'all') {
      url.searchParams.set('category', state.filters.category);
    } else {
      url.searchParams.delete('category');
    }
    if (state.filters.query.trim()) {
      url.searchParams.set('q', state.filters.query.trim());
    } else {
      url.searchParams.delete('q');
    }
    if (state.filters.sort !== 'featured') {
      url.searchParams.set('sort', state.filters.sort);
    } else {
      url.searchParams.delete('sort');
    }
    globalThis.history?.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API restrictions
  }
}

function renderHeroPricingIndicators() {
  const pricing = shell.getPricingState();
  if (dom.heroCurrencyMetric) {
    dom.heroCurrencyMetric.textContent = pricing.currency === 'USD' ? 'USD ($)' : 'BDT (৳)';
  }
  if (dom.heroShippingMetric) {
    dom.heroShippingMetric.textContent =
      pricing.visitorCountryCode === 'BD' ? 'Bangladesh Local' : 'International Air';
  }
}

function renderCatalogSourceBadge() {
  if (!dom.catalogSourcePill) return;
  const dot = document.createElement('span');
  dot.className = 'status-dot';
  dot.setAttribute('aria-hidden', 'true');

  const label = document.createTextNode(
    state.catalogSource === 'supabase' ? 'Live Supabase DB' : 'Demo Fallback Catalog'
  );
  dom.catalogSourcePill.replaceChildren(dot, label);
}

function renderCategoryChips() {
  if (!dom.categoryFilters) return;
  const chips = [{ slug: 'all', name: 'All Products' }];
  for (const cat of state.categories) {
    chips.push({ slug: cat.slug, name: cat.name });
  }

  const fragment = document.createDocumentFragment();
  for (const cat of chips) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = state.filters.category === cat.slug;
    btn.className = isActive ? 'filter-chip is-active' : 'filter-chip';
    btn.dataset.category = cat.slug;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.textContent = cat.name;
    fragment.appendChild(btn);
  }
  dom.categoryFilters.replaceChildren(fragment);
}

function updateCategoryButtonsUI() {
  const buttons = dom.categoryFilters?.querySelectorAll('.filter-chip') || [];
  for (const btn of buttons) {
    const isActive = btn.dataset.category === state.filters.category;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  }
}

function renderCategoryShowcase() {
  if (!dom.categoryShowcase) return;
  if (!state.categories.length || !state.products.length) {
    dom.categoryShowcase.hidden = true;
    return;
  }

  const countBySlug = new Map();
  for (const product of state.products) {
    const key = String(product.categorySlug || '').toLowerCase();
    countBySlug.set(key, (countBySlug.get(key) || 0) + 1);
  }

  const frag = document.createDocumentFragment();
  for (const cat of state.categories) {
    const count = countBySlug.get(String(cat.slug || '').toLowerCase()) || 0;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className =
      state.filters.category === cat.slug ? 'category-showcase-tile is-active' : 'category-showcase-tile';
    tile.dataset.showcaseCategory = cat.slug;

    const nameEl = document.createElement('span');
    nameEl.className = 'showcase-tile-name';
    nameEl.textContent = cat.name;

    const countEl = document.createElement('span');
    countEl.className = 'showcase-tile-count';
    countEl.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;

    tile.append(nameEl, countEl);
    frag.appendChild(tile);
  }
  dom.categoryShowcase.replaceChildren(frag);
  dom.categoryShowcase.hidden = false;
}

function renderNewArrivals() {
  if (!dom.newArrivalsSection || !dom.newArrivalsGrid) return;
  if (!state.products.length || state.error) {
    dom.newArrivalsSection.hidden = true;
    return;
  }

  const newest = filterProducts(state.products, { sort: 'newest' }).slice(0, 4);

  const qtyByProductId = new Map(getCart().map((item) => [String(item.id), item.qty]));
  const frag = document.createDocumentFragment();
  newest.forEach((product, idx) => {
    frag.appendChild(
      createProductCard(product, qtyByProductId.get(String(product.id)) || 0, idx < 2)
    );
  });
  dom.newArrivalsGrid.replaceChildren(frag);
  dom.newArrivalsSection.hidden = false;
}

function renderTopRated() {
  if (!dom.topRatedSection || !dom.topRatedGrid) return;
  if (!state.products.length || state.error) {
    dom.topRatedSection.hidden = true;
    return;
  }

  const topRated = filterProducts(
    state.products.filter((p) => (p.rating?.count ?? 0) > 0),
    { sort: 'rating-desc' }
  ).slice(0, 4);

  if (topRated.length === 0) {
    dom.topRatedSection.hidden = true;
    return;
  }

  const qtyByProductId = new Map(getCart().map((item) => [String(item.id), item.qty]));
  const frag = document.createDocumentFragment();
  topRated.forEach((product) => {
    frag.appendChild(
      createProductCard(product, qtyByProductId.get(String(product.id)) || 0, false)
    );
  });
  dom.topRatedGrid.replaceChildren(frag);
  dom.topRatedSection.hidden = false;
}

function renderCatalog() {
  const {
    loadingGrid,
    catalogState,
    productGrid,
    resultsCount,
    activeFilterBar,
    activeFilterSummary,
  } = dom;

  if (state.isLoading) {
    loadingGrid.hidden = false;
    catalogState.hidden = true;
    productGrid.hidden = true;
    resultsCount.textContent = 'Loading catalog...';
    activeFilterBar.hidden = true;
    return;
  }

  loadingGrid.hidden = true;

  if (state.error) {
    productGrid.hidden = true;
    catalogState.hidden = false;
    catalogState.classList.add('is-error');
    dom.catalogStateIcon.replaceChildren(createSvgIcon(ERROR_SVG_ELEMENTS));
    dom.catalogStateTitle.textContent = 'Unable to load product catalog';
    dom.catalogStateMessage.textContent = state.error;
    dom.catalogStateAction.textContent = 'Retry Loading';
    dom.catalogStateAction.dataset.stateAction = 'retry';
    resultsCount.textContent = 'Catalog unavailable';
    activeFilterBar.hidden = true;
    return;
  }

  if (state.products.length === 0) {
    productGrid.hidden = true;
    catalogState.hidden = false;
    catalogState.classList.remove('is-error');
    dom.catalogStateIcon.replaceChildren(createSvgIcon(EMPTY_SEARCH_SVG_ELEMENTS));
    dom.catalogStateTitle.textContent = 'No products available';
    dom.catalogStateMessage.textContent =
      'The storefront catalog is currently empty. Please refresh shortly.';
    dom.catalogStateAction.textContent = 'Refresh Catalog';
    dom.catalogStateAction.dataset.stateAction = 'retry';
    resultsCount.textContent = '0 products';
    activeFilterBar.hidden = true;
    return;
  }

  const filtered = filterProducts(state.products, state.filters);
  const totalCount = state.products.length;
  resultsCount.textContent = `Showing ${filtered.length} of ${totalCount} products`;

  const hasQuery = state.filters.query.trim().length > 0;
  const hasCategory = state.filters.category !== 'all';
  if (hasQuery || hasCategory) {
    const parts = [];
    if (hasCategory) {
      parts.push(
        `Category: ${getCategoryFilterLabel(state.filters.category, state.categories)}`
      );
    }
    if (hasQuery) {
      parts.push(`Search: "${state.filters.query.trim()}"`);
    }
    activeFilterSummary.textContent = parts.join(' · ');
    activeFilterBar.hidden = false;
  } else {
    activeFilterBar.hidden = true;
  }

  if (filtered.length === 0) {
    productGrid.hidden = true;
    catalogState.hidden = false;
    catalogState.classList.remove('is-error');
    dom.catalogStateIcon.replaceChildren(createSvgIcon(EMPTY_SEARCH_SVG_ELEMENTS));
    dom.catalogStateTitle.textContent = 'No matching products found';

    const categoryLabel = getCategoryFilterLabel(state.filters.category, state.categories);
    const trimmedQuery = state.filters.query.trim();
    dom.catalogStateMessage.textContent = trimmedQuery
      ? `No items matched "${trimmedQuery}" in ${categoryLabel}. Try another keyword or reset filters.`
      : `No items found in ${categoryLabel}.`;
    dom.catalogStateAction.textContent = 'Reset Filters';
    dom.catalogStateAction.dataset.stateAction = 'reset-filters';
    return;
  }

  catalogState.hidden = true;
  productGrid.hidden = false;

  const cartItems = getCart();
  const qtyByProductId = new Map(cartItems.map((item) => [String(item.id), item.qty]));

  const fragment = document.createDocumentFragment();
  filtered.forEach((product, index) => {
    fragment.appendChild(
      createProductCard(product, qtyByProductId.get(String(product.id)) || 0, index < 8)
    );
  });
  productGrid.replaceChildren(fragment);
}

function createProductCard(product, cartQty, eagerLoad = false) {
  const card = document.createElement('article');
  card.className = 'product-card';
  card.dataset.productId = String(product.id);

  const mediaWrap = document.createElement('div');
  mediaWrap.className = 'product-card-media';

  const mediaBtn = document.createElement('button');
  mediaBtn.type = 'button';
  mediaBtn.className = 'product-media-btn';
  mediaBtn.dataset.action = 'quick-view';
  mediaBtn.dataset.productId = String(product.id);
  mediaBtn.setAttribute('aria-label', `Quick view ${product.title}`);

  const img = document.createElement('img');
  img.className = 'product-media-img';
  img.loading = eagerLoad ? 'eager' : 'lazy';
  img.decoding = 'async';
  img.src = product.image;
  attachImageFallback(img, product.title);

  const hint = document.createElement('span');
  hint.className = 'product-quick-hint';
  hint.textContent = 'Quick View';

  mediaBtn.append(img, hint);

  const isSaved = state.wishlistIds.has(String(product.id));
  const wishBtn = document.createElement('button');
  wishBtn.type = 'button';
  wishBtn.className = isSaved ? 'product-wishlist-btn is-saved' : 'product-wishlist-btn';
  wishBtn.dataset.action = 'toggle-wishlist';
  wishBtn.dataset.productId = String(product.id);
  wishBtn.setAttribute('aria-pressed', String(isSaved));
  wishBtn.setAttribute('aria-label', isSaved ? `Remove ${product.title} from wishlist` : `Save ${product.title} to wishlist`);
  wishBtn.title = isSaved ? 'Saved in Wishlist' : 'Save to Wishlist';
  wishBtn.textContent = isSaved ? '♥' : '♡';

  mediaWrap.append(mediaBtn, wishBtn);

  const body = document.createElement('div');
  body.className = 'product-body';

  const metaRow = document.createElement('div');
  metaRow.className = 'product-card-meta-row';

  const badge = document.createElement('span');
  badge.className = 'category-badge';
  badge.textContent = product.categoryName;

  const stockBadge = createStockBadge(product.stockQty, product.lowStockThreshold);
  metaRow.append(badge, stockBadge);

  const titleLink = document.createElement('a');
  titleLink.className = 'product-title-btn';
  titleLink.href = buildStorePageHref('product.html', `slug=${encodeURIComponent(product.slug)}`);
  titleLink.title = product.title;

  const titleEl = document.createElement('h3');
  titleEl.className = 'product-title';
  titleEl.textContent = product.title;
  titleLink.appendChild(titleEl);

  const ratingEl = createRatingBlock(product.rating);

  const footer = document.createElement('div');
  footer.className = 'product-footer';

  const priceRow = document.createElement('div');
  priceRow.className = 'product-price-row';

  const priceStack = document.createElement('div');
  priceStack.className = 'product-price-stack';

  const priceEl = document.createElement('span');
  priceEl.className = 'product-price';
  priceEl.textContent = shell.formatProductPrice(product);
  priceStack.appendChild(priceEl);

  if (product.compareAtBasePricePoisha && product.compareAtBasePricePoisha > product.basePricePoisha) {
    const compareEl = document.createElement('span');
    compareEl.className = 'product-compare-price';
    compareEl.textContent = shell.formatProductPrice({ basePricePoisha: product.compareAtBasePricePoisha });
    priceStack.appendChild(compareEl);
  }

  const inCartPill = document.createElement('span');
  inCartPill.className = 'product-in-cart-pill';
  inCartPill.dataset.role = 'in-cart-pill';
  if (cartQty > 0) {
    inCartPill.textContent = `In cart: ${cartQty}`;
  } else {
    inCartPill.hidden = true;
  }

  priceRow.append(priceStack, inCartPill);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn-primary add-to-cart-btn';
  addBtn.dataset.action = 'add-to-cart';
  addBtn.dataset.productId = String(product.id);
  if (product.stockQty <= 0) {
    addBtn.disabled = true;
    addBtn.textContent = 'Out of Stock';
  } else {
    addBtn.textContent = 'Add to Cart';
  }

  footer.append(priceRow, addBtn);
  body.append(metaRow, titleLink, ratingEl, footer);
  card.append(mediaWrap, body);
  return card;
}

function syncProductCardWishlistStates() {
  const buttons = document.querySelectorAll('[data-action="toggle-wishlist"][data-product-id]');
  for (const btn of buttons) {
    const id = String(btn.dataset.productId || '');
    const saved = state.wishlistIds.has(id);
    btn.classList.toggle('is-saved', saved);
    btn.setAttribute('aria-pressed', String(saved));
    btn.textContent = saved ? '♥' : '♡';
    btn.title = saved ? 'Saved in Wishlist' : 'Save to Wishlist';
  }
}

function syncProductCardQuantities(cartItems) {
  const qtyMap = new Map(cartItems.map((item) => [String(item.id), item.qty]));
  const cards = document.querySelectorAll('.product-card[data-product-id]');
  for (const card of cards) {
    const id = card.dataset.productId;
    const pill = card.querySelector('[data-role="in-cart-pill"]');
    if (!pill) continue;
    const qty = qtyMap.get(id) || 0;
    if (qty > 0) {
      pill.textContent = `In cart: ${qty}`;
      pill.hidden = false;
    } else {
      pill.textContent = '';
      pill.hidden = true;
    }
  }
}

function openProductQuickView(productId) {
  const product = state.products.find((item) => String(item.id) === String(productId));
  if (!product) return;

  state.activeQuickViewProductId = product.id;
  const quickAddTimer = buttonFeedbackTimers.get(dom.productModalAddBtn);
  if (quickAddTimer) {
    clearTimeout(quickAddTimer);
    buttonFeedbackTimers.delete(dom.productModalAddBtn);
  }

  dom.productModalAddBtn.classList.remove('is-added');
  if (product.stockQty <= 0) {
    dom.productModalAddBtn.disabled = true;
    dom.productModalAddBtn.textContent = 'Out of Stock';
  } else {
    dom.productModalAddBtn.disabled = false;
    dom.productModalAddBtn.textContent = 'Add to Cart';
  }

  dom.productModalImage.dataset.fallbackApplied = 'false';
  dom.productModalImage.src = product.image;
  dom.productModalImage.alt = product.title;
  dom.productModalCategory.textContent = product.categoryName;

  const badge = createStockBadge(product.stockQty, product.lowStockThreshold);
  dom.productModalStock.className = badge.className;
  dom.productModalStock.textContent = badge.textContent;

  dom.productModalTitle.textContent = product.title;
  dom.productModalRating.replaceChildren(createRatingBlock(product.rating));
  dom.productModalPrice.textContent = shell.formatProductPrice(product);
  dom.productModalDescription.textContent = product.description;

  if (dom.productModalDetailLink) {
    dom.productModalDetailLink.href = buildStorePageHref(
      'product.html',
      `slug=${encodeURIComponent(product.slug)}`
    );
  }

  shell.openOverlay('product');
}

function handleAddProductToCart(productId, buttonEl = null) {
  const product = state.products.find((item) => String(item.id) === String(productId));
  if (!product) return;
  if (product.stockQty <= 0) {
    shell.toast('This item is currently out of stock.', 'warning');
    return;
  }

  const updated = addToCart(product);
  const currentQty = updated.find((i) => String(i.id) === String(product.id))?.qty || 1;

  if (state.supabaseClient && state.authUser) {
    syncCartItemMutation({
      client: state.supabaseClient,
      userId: state.authUser.id,
      productId: product.id,
      quantity: currentQty,
    }).catch(() => {
      // Retain local persistence seamlessly on transient network failure
    });
  }

  shell.triggerBadgeBump();
  shell.toast(
    `Added "${product.title.slice(0, 34)}${product.title.length > 34 ? '...' : ''}" to cart`
  );

  if (buttonEl) {
    const existingTimer = buttonFeedbackTimers.get(buttonEl);
    if (existingTimer) clearTimeout(existingTimer);

    buttonEl.classList.add('is-added');
    buttonEl.textContent = 'Added ✓';
    const timer = setTimeout(() => {
      buttonEl.classList.remove('is-added');
      buttonEl.textContent = 'Add to Cart';
    }, 950);
    buttonFeedbackTimers.set(buttonEl, timer);
  }
}

async function handleToggleProductWishlist(productId, buttonEl = null) {
  if (!state.supabaseClient || !state.authUser) {
    shell.toast('Sign in to save items to your wishlist.', 'warning');
    return;
  }
  if (buttonEl) buttonEl.disabled = true;
  try {
    const res = await toggleWishlistItem({
      client: state.supabaseClient,
      userId: state.authUser.id,
      productId,
    });
    if (res.saved) {
      state.wishlistIds.add(String(productId));
      shell.toast('Saved item to your Wishlist.');
    } else {
      state.wishlistIds.delete(String(productId));
      shell.toast('Removed item from your Wishlist.');
    }
    syncProductCardWishlistStates();
  } catch (err) {
    shell.toast(err?.message || 'Unable to update wishlist.', 'warning');
  } finally {
    if (buttonEl) buttonEl.disabled = false;
  }
}

function resetAllFilters() {
  state.filters.category = 'all';
  state.filters.query = '';
  state.filters.sort = 'featured';
  dom.searchInput.value = '';
  dom.searchClearBtn.hidden = true;
  dom.sortSelect.value = 'featured';
  updateCategoryButtonsUI();
  renderCategoryShowcase();
  syncFilterUrlState();
  renderCatalog();
}

async function loadCatalog() {
  if (fetchController) {
    fetchController.abort();
  }
  fetchController = new AbortController();

  state.isLoading = true;
  state.error = null;
  dom.heroProductCount.textContent = '--';
  renderCatalog();

  try {
    const catalog = await fetchCatalogData({
      supabaseClient: state.supabaseClient,
      signal: fetchController.signal,
    });

    state.products = catalog.products;
    state.categories = catalog.categories;
    state.catalogSource = catalog.source;
    state.isLoading = false;
    state.error = null;

    shell.setPricingContext({ pricingRules: catalog.pricingRules });
    dom.heroProductCount.textContent = String(catalog.products.length);
    renderCatalogSourceBadge();
    renderCategoryChips();
    renderCategoryShowcase();

    // Migrate legacy numeric localStorage cart items -> canonical UUIDs & latest pricing
    reconcileCartWithCatalog(catalog.products);

    // Sync guest cart & wishlist with authenticated Supabase when signed in
    await Promise.all([syncAuthenticatedCart(), syncAuthenticatedWishlist()]);

    renderNewArrivals();
    renderTopRated();
    renderCatalog();
  } catch (error) {
    if (error?.name === 'AbortError') return;
    state.products = [];
    state.isLoading = false;
    state.error = error?.message || 'Unable to load products.';
    dom.heroProductCount.textContent = '--';
    renderCategoryShowcase();
    renderNewArrivals();
    renderTopRated();
    renderCatalog();
  }
}

function handleCatalogGridClick(event) {
  const trigger = event.target.closest('[data-action]');
  if (!trigger) return;
  const productId = parseProductIdentifier(trigger.dataset.productId);
  if (productId === null) return;

  if (trigger.dataset.action === 'add-to-cart') {
    handleAddProductToCart(productId, trigger);
  } else if (trigger.dataset.action === 'quick-view') {
    openProductQuickView(productId);
  } else if (trigger.dataset.action === 'toggle-wishlist') {
    handleToggleProductWishlist(productId, trigger);
  }
}

function bindEvents() {
  dom.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
  });

  dom.searchInput.addEventListener('input', (event) => {
    const query = event.target.value;
    state.filters.query = query;
    dom.searchClearBtn.hidden = query.trim().length === 0;
    syncFilterUrlState();
    renderCatalog();
  });

  dom.searchClearBtn.addEventListener('click', () => {
    state.filters.query = '';
    dom.searchInput.value = '';
    dom.searchClearBtn.hidden = true;
    syncFilterUrlState();
    renderCatalog();
    dom.searchInput.focus();
  });

  dom.categoryFilters.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-category]');
    if (!chip) return;
    const category = chip.dataset.category || 'all';
    if (state.filters.category === category) return;
    state.filters.category = category;
    updateCategoryButtonsUI();
    renderCategoryShowcase();
    syncFilterUrlState();
    renderCatalog();
  });

  dom.categoryShowcase?.addEventListener('click', (event) => {
    const tile = event.target.closest('[data-showcase-category]');
    if (!tile) return;
    const category = tile.dataset.showcaseCategory || 'all';
    state.filters.category = category;
    updateCategoryButtonsUI();
    renderCategoryShowcase();
    syncFilterUrlState();
    renderCatalog();
    document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
  });

  dom.sortSelect.addEventListener('change', (event) => {
    state.filters.sort = event.target.value;
    syncFilterUrlState();
    renderCatalog();
  });

  dom.resetFiltersBtn.addEventListener('click', resetAllFilters);

  dom.catalogStateAction.addEventListener('click', () => {
    const action = dom.catalogStateAction.dataset.stateAction;
    if (action === 'reset-filters') {
      resetAllFilters();
    } else {
      loadCatalog();
    }
  });

  dom.productGrid.addEventListener('click', handleCatalogGridClick);
  dom.newArrivalsGrid?.addEventListener('click', handleCatalogGridClick);
  dom.topRatedGrid?.addEventListener('click', handleCatalogGridClick);

  attachImageFallback(dom.productModalImage, 'Product preview');
  dom.productModalAddBtn.addEventListener('click', () => {
    if (state.activeQuickViewProductId !== null) {
      handleAddProductToCart(state.activeQuickViewProductId, dom.productModalAddBtn);
    }
  });
}

export async function initApp() {
  if (state.isInitialized) return;
  state.isInitialized = true;

  dom = queryDomElements();
  readInitialFiltersFromUrl();

  shell = createStoreShell({
    onCurrencyChange: () => {
      renderHeroPricingIndicators();
      renderNewArrivals();
      renderTopRated();
      renderCatalog();
      if (state.activeQuickViewProductId !== null) {
        const activeProd = state.products.find(
          (p) => String(p.id) === String(state.activeQuickViewProductId)
        );
        if (activeProd && dom.productModalPrice) {
          dom.productModalPrice.textContent = shell.formatProductPrice(activeProd);
        }
      }
    },
    onCartMutated: (productId, nextQty) => {
      if (state.supabaseClient && state.authUser) {
        syncCartItemMutation({
          client: state.supabaseClient,
          userId: state.authUser.id,
          productId,
          quantity: nextQty,
        }).catch(() => {});
      }
    },
    onCartCleared: () => {
      if (state.supabaseClient && state.authUser) {
        clearDatabaseCart({
          client: state.supabaseClient,
          userId: state.authUser.id,
        }).catch(() => {});
      }
    },
  });

  const { recoveredFromCorruption } = initCart();
  subscribeCart((items) => {
    shell.renderCart(items);
    syncProductCardQuantities(items);
  });

  shell.bindShellEvents();
  bindEvents();

  sessionUnsubscribe?.();
  sessionUnsubscribe = subscribeSession(
    async (snapshot) => {
      const previousUserId = state.authUser?.id || null;
      const nextUser = snapshot?.user || null;
      state.authUser = nextUser;

      if (snapshot?.lastEvent === 'SIGNED_OUT' && previousUserId && !nextUser) {
        sessionSyncToken += 1;
        state.wishlistIds = new Set();
        syncProductCardWishlistStates();
        replaceCartItems([]);
        return;
      }

      if (
        snapshot?.lastEvent === 'SIGNED_IN' &&
        !previousUserId &&
        nextUser &&
        state.products.length > 0 &&
        state.supabaseClient
      ) {
        await Promise.all([syncAuthenticatedCart(), syncAuthenticatedWishlist()]);
        syncProductCardWishlistStates();
      }
    },
    { emitImmediate: false }
  );

  const runtime = await getSupabaseRuntime();
  state.supabaseClient = runtime.client;
  const initialSession = await initSessionManager();
  state.authUser = initialSession.user || null;

  const geoEndpoint = runtime.config?.features?.geoEndpoint || null;
  const visitorContext = await detectVisitorContext({ geoEndpoint });

  shell.setPricingContext({
    currency: visitorContext.currency,
    visitorCountryCode: visitorContext.countryCode,
  });
  renderHeroPricingIndicators();

  if (recoveredFromCorruption) {
    shell.toast('Recovered and sanitized stored cart data.', 'warning');
  }

  await loadCatalog();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp, { once: true });
  } else {
    initApp();
  }
}
