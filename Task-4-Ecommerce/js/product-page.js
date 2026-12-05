import { fetchProductDetail } from './api.js';
import { addToCart, getCart, initCart, replaceCartItems, subscribeCart } from './cart.js';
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
import { buildStorePageHref, createSvgIcon, formatMinorCurrency } from './utils.js';

const state = {
  product: null,
  selectedQty: 1,
  wishlistIds: new Set(),
  supabaseClient: null,
  authUser: null,
  isInitialized: false,
};

let dom = {};
let shell = null;
let sessionUnsubscribe = null;
let sessionSyncToken = 0;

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

function queryDom() {
  return {
    searchForm: document.getElementById('detail-search-form'),
    searchInput: document.getElementById('detail-search-input'),
    breadcrumbCat: document.getElementById('detail-breadcrumb-category'),
    breadcrumbTitle: document.getElementById('detail-breadcrumb-title'),
    detailState: document.getElementById('detail-state'),
    detailStateIcon: document.getElementById('detail-state-icon'),
    detailStateTitle: document.getElementById('detail-state-title'),
    detailStateMessage: document.getElementById('detail-state-message'),
    detailContent: document.getElementById('detail-content'),
    mainImage: document.getElementById('detail-main-image'),
    thumbnails: document.getElementById('detail-thumbnails'),
    categoryBadge: document.getElementById('detail-category-badge'),
    stockBadge: document.getElementById('detail-stock-badge'),
    demoBadge: document.getElementById('detail-demo-badge'),
    title: document.getElementById('detail-title'),
    rating: document.getElementById('detail-rating'),
    price: document.getElementById('detail-price'),
    comparePrice: document.getElementById('detail-compare-price'),
    description: document.getElementById('detail-description'),
    sku: document.getElementById('detail-sku'),
    weight: document.getElementById('detail-weight'),
    basePrice: document.getElementById('detail-base-price'),
    shippingClass: document.getElementById('detail-shipping-class'),
    qtyDec: document.getElementById('detail-qty-dec'),
    qtyVal: document.getElementById('detail-qty-val'),
    qtyInc: document.getElementById('detail-qty-inc'),
    addBtn: document.getElementById('detail-add-btn'),
    wishlistBtn: document.getElementById('detail-wishlist-btn'),
    shippingNote: document.getElementById('detail-shipping-note'),
  };
}

function updateWishlistButtonUI() {
  if (!dom.wishlistBtn || !state.product) return;
  const saved = state.wishlistIds.has(String(state.product.id));
  dom.wishlistBtn.setAttribute('aria-pressed', String(saved));
  dom.wishlistBtn.textContent = saved ? '♥ Saved in Wishlist' : '♡ Save to Wishlist';
}

async function syncAuthenticatedWishlist() {
  if (!state.supabaseClient || !state.authUser) {
    state.wishlistIds = new Set();
    updateWishlistButtonUI();
    return;
  }
  try {
    state.wishlistIds = await fetchWishlistProductIds({
      client: state.supabaseClient,
      userId: state.authUser.id,
    });
    updateWishlistButtonUI();
  } catch {
    // Keep current heart state cleanly
  }
}

function renderProductDetail() {
  const product = state.product;
  if (!product) return;

  document.title = `${product.title} | AromaByte`;
  dom.detailState.hidden = true;
  dom.detailContent.hidden = false;

  dom.breadcrumbCat.textContent = product.categoryName;
  dom.breadcrumbCat.href = buildStorePageHref(
    'index.html',
    `category=${encodeURIComponent(product.categorySlug)}`
  );
  dom.breadcrumbTitle.textContent = product.title;

  dom.mainImage.dataset.fallbackApplied = 'false';
  dom.mainImage.src = product.image;
  attachImageFallback(dom.mainImage, product.title);

  // Gallery thumbnails
  const thumbsFrag = document.createDocumentFragment();
  product.images.forEach((imgObj, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = idx === 0 ? 'detail-thumb-btn is-active' : 'detail-thumb-btn';
    btn.setAttribute('aria-label', `View image ${idx + 1} of ${product.title}`);
    btn.setAttribute('aria-pressed', String(idx === 0));

    const img = document.createElement('img');
    img.src = imgObj.imageUrl;
    attachImageFallback(img, imgObj.altText);

    btn.appendChild(img);
    btn.addEventListener('click', () => {
      dom.mainImage.dataset.fallbackApplied = 'false';
      dom.mainImage.src = imgObj.imageUrl;
      dom.mainImage.alt = imgObj.altText || product.title;
      for (const sibling of dom.thumbnails.querySelectorAll('.detail-thumb-btn')) {
        sibling.classList.remove('is-active');
        sibling.setAttribute('aria-pressed', 'false');
      }
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
    });
    thumbsFrag.appendChild(btn);
  });
  dom.thumbnails.replaceChildren(thumbsFrag);

  dom.categoryBadge.textContent = product.categoryName;
  const stockEl = createStockBadge(product.stockQty, product.lowStockThreshold);
  dom.stockBadge.className = stockEl.className;
  dom.stockBadge.textContent = stockEl.textContent;
  dom.demoBadge.hidden = !product.isDemo;

  dom.title.textContent = product.title;
  dom.rating.replaceChildren(createRatingBlock(product.rating));
  dom.price.textContent = shell.formatProductPrice(product);
  if (dom.comparePrice) {
    if (product.compareAtBasePricePoisha && product.compareAtBasePricePoisha > product.basePricePoisha) {
      dom.comparePrice.hidden = false;
      dom.comparePrice.textContent = shell.formatProductPrice({ basePricePoisha: product.compareAtBasePricePoisha });
    } else {
      dom.comparePrice.hidden = true;
      dom.comparePrice.textContent = '';
    }
  }
  updateWishlistButtonUI();
  dom.description.textContent = product.description;

  dom.sku.textContent = product.sku;
  dom.weight.textContent = `${(product.weightGrams / 1000).toFixed(2)} kg (${product.weightGrams}g)`;
  dom.basePrice.textContent = formatMinorCurrency(product.basePricePoisha, 'BDT');
  dom.shippingClass.textContent = product.isOversized
    ? 'Oversized Air/Ground'
    : product.shippingClass.replace(/\b\w/g, (c) => c.toUpperCase());

  if (product.stockQty <= 0) {
    dom.addBtn.disabled = true;
    dom.addBtn.textContent = 'Out of Stock';
    dom.qtyDec.disabled = true;
    dom.qtyInc.disabled = true;
  } else {
    dom.addBtn.disabled = false;
    dom.addBtn.textContent = 'Add to Cart';
  }

  const pricing = shell.getPricingState();
  dom.shippingNote.textContent =
    pricing.visitorCountryCode === 'BD'
      ? 'Domestic Bangladesh courier rates calculated by delivery zone and package weight at checkout.'
      : 'International air shipping calculated by destination country, package weight, and handling rules at checkout.';
}

function showStateMessage({ title, message, isError = false }) {
  dom.detailContent.hidden = true;
  dom.detailState.hidden = false;
  dom.detailState.classList.toggle('is-error', isError);
  dom.detailStateIcon.replaceChildren(
    createSvgIcon(isError ? ERROR_SVG_ELEMENTS : EMPTY_SEARCH_SVG_ELEMENTS)
  );
  dom.detailStateTitle.textContent = title;
  dom.detailStateMessage.textContent = message;
  dom.breadcrumbTitle.textContent = title;
}

function bindEvents() {
  dom.searchForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = dom.searchInput?.value.trim() || '';
    globalThis.location.href = q
      ? buildStorePageHref('index.html', `q=${encodeURIComponent(q)}`)
      : buildStorePageHref('index.html');
  });

  dom.qtyDec?.addEventListener('click', () => {
    if (state.selectedQty > 1) {
      state.selectedQty -= 1;
      dom.qtyVal.textContent = String(state.selectedQty);
    }
  });

  dom.qtyInc?.addEventListener('click', () => {
    const maxCap = Math.min(99, state.product?.stockQty || 99);
    if (state.selectedQty < maxCap) {
      state.selectedQty += 1;
      dom.qtyVal.textContent = String(state.selectedQty);
    }
  });

  dom.addBtn?.addEventListener('click', () => {
    if (!state.product || state.product.stockQty <= 0) return;
    const updated = addToCart(state.product, state.selectedQty);
    const totalQty = updated.find((i) => String(i.id) === String(state.product.id))?.qty || 1;

    if (state.supabaseClient && state.authUser) {
      syncCartItemMutation({
        client: state.supabaseClient,
        userId: state.authUser.id,
        productId: state.product.id,
        quantity: totalQty,
      }).catch(() => {});
    }

    shell.triggerBadgeBump();
    shell.toast(`Added ${state.selectedQty} × "${state.product.title.slice(0, 30)}..." to cart`);
  });

  dom.wishlistBtn?.addEventListener('click', async () => {
    if (!state.product) return;
    if (!state.supabaseClient || !state.authUser) {
      shell.toast('Sign in to save items to your wishlist.', 'warning');
      return;
    }
    dom.wishlistBtn.disabled = true;
    try {
      const res = await toggleWishlistItem({
        client: state.supabaseClient,
        userId: state.authUser.id,
        productId: state.product.id,
      });
      if (res.saved) {
        state.wishlistIds.add(String(state.product.id));
        shell.toast('Saved to your Wishlist.');
      } else {
        state.wishlistIds.delete(String(state.product.id));
        shell.toast('Removed from your Wishlist.');
      }
      updateWishlistButtonUI();
    } catch (err) {
      shell.toast(err?.message || 'Unable to update wishlist.', 'warning');
    } finally {
      dom.wishlistBtn.disabled = false;
    }
  });
}

async function initProductPage() {
  if (state.isInitialized) return;
  state.isInitialized = true;
  dom = queryDom();

  shell = createStoreShell({
    onCurrencyChange: () => {
      if (state.product) {
        dom.price.textContent = shell.formatProductPrice(state.product);
        if (dom.comparePrice && state.product.compareAtBasePricePoisha > state.product.basePricePoisha) {
          dom.comparePrice.textContent = shell.formatProductPrice({ basePricePoisha: state.product.compareAtBasePricePoisha });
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

  initCart();
  subscribeCart((items) => {
    shell.renderCart(items);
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
        updateWishlistButtonUI();
        replaceCartItems([]);
        return;
      }

      if (
        snapshot?.lastEvent === 'SIGNED_IN' &&
        !previousUserId &&
        nextUser &&
        state.supabaseClient
      ) {
        await Promise.all([syncAuthenticatedCart(), syncAuthenticatedWishlist()]);
      }
    },
    { emitImmediate: false }
  );

  const runtime = await getSupabaseRuntime();
  state.supabaseClient = runtime.client;
  const initialSession = await initSessionManager();
  state.authUser = initialSession.user || null;
  if (state.supabaseClient && state.authUser) {
    Promise.all([syncAuthenticatedCart(), syncAuthenticatedWishlist()]);
  }

  const visitorContext = await detectVisitorContext({
    geoEndpoint: runtime.config?.features?.geoEndpoint || null,
  });
  shell.setPricingContext({
    currency: visitorContext.currency,
    visitorCountryCode: visitorContext.countryCode,
  });

  const params = new URLSearchParams(globalThis.location?.search || '');
  const slug = params.get('slug') || '';
  const id = params.get('id') || '';

  if (!slug && !id) {
    showStateMessage({
      title: 'Product not specified',
      message: 'Choose any product from the AromaByte storefront to inspect its details.',
    });
    return;
  }

  try {
    const { product, pricingRules } = await fetchProductDetail({
      slug,
      id,
      supabaseClient: state.supabaseClient,
    });
    shell.setPricingContext({ pricingRules });

    if (!product) {
      showStateMessage({
        title: 'Product not found',
        message: 'We could not find a matching active product in the catalog.',
      });
      return;
    }

    state.product = product;
    renderProductDetail();
  } catch (error) {
    showStateMessage({
      title: 'Unable to load product details',
      message: error?.message || 'A network error occurred while loading this item.',
      isError: true,
    });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProductPage, { once: true });
  } else {
    initProductPage();
  }
}
