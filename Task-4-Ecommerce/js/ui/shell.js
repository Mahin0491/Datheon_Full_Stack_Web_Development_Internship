import {
  clearCart,
  getCart,
  getCartUnitCount,
  removeFromCart,
  updateQuantity,
} from '../cart.js';
import { buildOrderSummary, processSimulatedCheckout } from '../checkout.js';
import {
  calculateEstimatedCartTotals,
  convertBasePoishaToMinor,
  convertUsdCentsToBdtPoisha,
  DEFAULT_PRICING_RULES,
  normalizeCurrency,
} from '../services/currency-service.js';
import { saveManualCurrencyPreference } from '../services/geo-service.js';
import { signOutSession, subscribeSession } from '../services/session-manager.js';
import { getSupabaseRuntime } from '../services/supabase-client.js';
import {
  buildStorePageHref,
  formatMinorCurrency,
  parseProductIdentifier,
  syncLocalConfigLinks,
} from '../utils.js';
import {
  attachImageFallback,
  setBackgroundShellLocked,
  showToast,
  trapDialogTabKey,
} from './dom.js';

/**
 * Shared Storefront Shell Controller:
 * Manages currency selector, accessible header authentication state,
 * slide-out cart drawer, preview checkout modal, product quick-view modal,
 * focus trapping, and toast notifications across pages.
 */
export function createStoreShell({
  onCurrencyChange = null,
  onCartMutated = null,
  onCartCleared = null,
  onQuickViewAction = null,
} = {}) {
  const dom = {
    appShell: document.getElementById('app-shell'),
    currencySelect: document.getElementById('currency-select'),
    headerAuthLink: document.getElementById('header-auth-link'),
    headerUserMenu: document.getElementById('header-user-menu'),
    headerAccountLink: document.getElementById('header-account-link'),
    headerOrdersLink: document.getElementById('header-orders-link'),
    headerAdminLink: document.getElementById('header-admin-link'),
    headerUserPill: document.getElementById('header-user-pill'),
    headerUserAvatar: document.getElementById('header-user-avatar'),
    headerUserName: document.getElementById('header-user-name'),
    headerLogoutBtn: document.getElementById('header-logout-btn'),
    announcementText: document.getElementById('announcement-text'),
    cartToggleBtn: document.getElementById('cart-toggle-btn'),
    cartBadge: document.getElementById('cart-badge'),

    // Cart Drawer
    cartBackdrop: document.getElementById('cart-backdrop'),
    cartDrawer: document.getElementById('cart-drawer'),
    cartCloseBtn: document.getElementById('cart-close-btn'),
    cartDrawerCount: document.getElementById('cart-drawer-count'),
    shippingProgress: document.getElementById('shipping-progress'),
    shippingProgressText: document.getElementById('shipping-progress-text'),
    shippingProgressFill: document.getElementById('shipping-progress-fill'),
    cartEmptyState: document.getElementById('cart-empty-state'),
    cartContinueBtn: document.getElementById('cart-continue-btn'),
    cartItemsList: document.getElementById('cart-items-list'),
    cartFooter: document.getElementById('cart-footer'),
    cartSubtotal: document.getElementById('cart-subtotal'),
    cartTaxLabel: document.getElementById('cart-tax-label'),
    cartTax: document.getElementById('cart-tax'),
    cartShippingLabel: document.getElementById('cart-shipping-label'),
    cartShipping: document.getElementById('cart-shipping'),
    cartGrandTotal: document.getElementById('cart-grand-total'),
    cartSimNote: document.getElementById('cart-sim-note'),
    checkoutOpenBtn: document.getElementById('checkout-open-btn'),
    cartClearBtn: document.getElementById('cart-clear-btn'),

    // Checkout Preview Modal
    modalBackdrop: document.getElementById('modal-backdrop'),
    checkoutModal: document.getElementById('checkout-modal'),
    checkoutCloseBtn: document.getElementById('checkout-close-btn'),
    checkoutReviewView: document.getElementById('checkout-review-view'),
    checkoutSuccessView: document.getElementById('checkout-success-view'),
    checkoutItemCount: document.getElementById('checkout-item-count'),
    checkoutItemsList: document.getElementById('checkout-items-list'),
    checkoutSubtotal: document.getElementById('checkout-subtotal'),
    checkoutTaxLabel: document.getElementById('checkout-tax-label'),
    checkoutTax: document.getElementById('checkout-tax'),
    checkoutShippingLabel: document.getElementById('checkout-shipping-label'),
    checkoutShipping: document.getElementById('checkout-shipping'),
    checkoutGrandTotal: document.getElementById('checkout-grand-total'),
    checkoutBackBtn: document.getElementById('checkout-back-btn'),
    checkoutConfirmBtn: document.getElementById('checkout-confirm-btn'),
    checkoutOrderNumber: document.getElementById('checkout-order-number'),
    checkoutConfirmedItems: document.getElementById('checkout-confirmed-items'),
    checkoutConfirmedTotal: document.getElementById('checkout-confirmed-total'),
    checkoutReturnBtn: document.getElementById('checkout-return-btn'),

    // Optional Quick-View Modal (index.html)
    productModal: document.getElementById('product-modal'),
    productModalCloseBtn: document.getElementById('product-modal-close-btn'),
    toastRegion: document.getElementById('toast-region'),
  };

  const state = {
    currency: 'BDT',
    visitorCountryCode: 'BD',
    pricingRules: DEFAULT_PRICING_RULES,
    activeOverlay: 'none',
    checkoutStage: 'review',
    lastFocusedElement: null,
  };

  const hideTimers = new WeakMap();
  let sessionUnsubscribe = null;
  let shellEventsBound = false;

  function buildPageHref(pageFile) {
    return buildStorePageHref(pageFile);
  }

  function buildSignInHref() {
    const loc = globalThis.location;
    if (!loc || loc.protocol === 'about:' || !loc.pathname) {
      return './auth.html#login';
    }
    const file = loc.pathname.split('/').pop() || 'index.html';
    const nextTarget = `./${file}${loc.search || ''}`;
    return `./auth.html?next=${encodeURIComponent(nextTarget)}#login`;
  }

  function renderAuthHeader(sessionSnapshot) {
    if (!dom.headerAuthLink && !dom.headerUserMenu) return;
    if (dom.headerOrdersLink) {
      dom.headerOrdersLink.href = buildPageHref('orders.html');
    }
    if (dom.headerAccountLink) {
      dom.headerAccountLink.href = buildPageHref('account.html');
    }
    const isAdmin =
      sessionSnapshot?.status === 'authenticated' &&
      sessionSnapshot?.profile?.role === 'admin' &&
      sessionSnapshot?.profile?.is_active !== false;
    if (dom.headerAdminLink) {
      dom.headerAdminLink.href = buildPageHref('admin.html');
      dom.headerAdminLink.hidden = !isAdmin;
    }

    const isSignedIn =
      sessionSnapshot?.status === 'authenticated' && Boolean(sessionSnapshot?.user);

    if (isSignedIn) {
      const displayName =
        sessionSnapshot?.profile?.full_name ||
        sessionSnapshot?.profile?.fullName ||
        sessionSnapshot?.user?.user_metadata?.full_name ||
        sessionSnapshot?.user?.email?.split('@')[0] ||
        'Customer';
      const initial = displayName.trim().charAt(0).toUpperCase() || 'A';

      if (dom.headerAuthLink) dom.headerAuthLink.hidden = true;
      if (dom.headerUserMenu) dom.headerUserMenu.hidden = false;
      if (dom.headerUserName) dom.headerUserName.textContent = displayName;
      if (dom.headerUserAvatar) dom.headerUserAvatar.textContent = initial;
      if (dom.headerUserPill) {
        dom.headerUserPill.title = sessionSnapshot.user.email
          ? `Signed in as ${displayName} (${sessionSnapshot.user.email})`
          : `Signed in as ${displayName}`;
      }
      return;
    }

    if (dom.headerUserMenu) dom.headerUserMenu.hidden = true;
    if (dom.headerAdminLink) dom.headerAdminLink.hidden = true;
    if (dom.headerUserName) dom.headerUserName.textContent = 'Customer';
    if (dom.headerUserAvatar) dom.headerUserAvatar.textContent = 'A';
    if (dom.headerAuthLink) {
      dom.headerAuthLink.hidden = false;
      dom.headerAuthLink.href = buildSignInHref();
    }
  }

  function toast(message, variant = 'default') {
    showToast(dom.toastRegion, message, variant);
  }

  function triggerBadgeBump() {
    if (!dom.cartBadge) return;
    dom.cartBadge.classList.remove('is-bumped');
    void dom.cartBadge.offsetWidth;
    dom.cartBadge.classList.add('is-bumped');
    setTimeout(() => {
      dom.cartBadge.classList.remove('is-bumped');
    }, 180);
  }

  function getItemUnitMinor(item) {
    const basePoisha = Number.isInteger(item.basePricePoisha)
      ? item.basePricePoisha
      : convertUsdCentsToBdtPoisha(item.priceCents ?? 0, state.pricingRules.bdtPerUsd);
    return convertBasePoishaToMinor(
      basePoisha,
      state.currency,
      state.pricingRules.bdtPerUsd,
      item.usdOverrideCents ?? null
    );
  }

  function formatItemPrice(item) {
    return formatMinorCurrency(getItemUnitMinor(item), state.currency);
  }

  function setPricingContext({ currency, visitorCountryCode, pricingRules } = {}) {
    if (currency) {
      state.currency = normalizeCurrency(currency);
      if (dom.currencySelect) {
        dom.currencySelect.value = state.currency;
      }
    }
    if (visitorCountryCode) {
      state.visitorCountryCode = String(visitorCountryCode).toUpperCase();
    }
    if (pricingRules) {
      state.pricingRules = { ...DEFAULT_PRICING_RULES, ...pricingRules };
    }
    updateAnnouncementCopy();
    renderCart(getCart());
  }

  function updateAnnouncementCopy() {
    if (!dom.announcementText) return;
    const isDomestic = state.visitorCountryCode === 'BD';
    const thresholdMinor = convertBasePoishaToMinor(
      state.pricingRules.domesticFreeThresholdPoisha,
      state.currency,
      state.pricingRules.bdtPerUsd
    );

    if (isDomestic) {
      dom.announcementText.textContent = `Bangladesh Delivery · Currency: ${state.currency} · Complimentary shipping estimate above ${formatMinorCurrency(thresholdMinor, state.currency)}`;
    } else {
      dom.announcementText.textContent = `International Air Delivery · Currency: ${state.currency} · Weight & destination rates verified at checkout`;
    }
  }

  function createCartItemElement(item) {
    const li = document.createElement('li');
    li.className = 'cart-item';
    li.dataset.productId = String(item.id);

    const thumb = document.createElement('div');
    thumb.className = 'cart-item-thumb';

    const img = document.createElement('img');
    img.src = item.image;
    attachImageFallback(img, item.title);
    thumb.appendChild(img);

    const info = document.createElement('div');
    info.className = 'cart-item-info';

    const top = document.createElement('div');
    top.className = 'cart-item-top';

    const title = document.createElement('h3');
    title.className = 'cart-item-title';
    title.textContent = item.title;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'cart-item-remove';
    removeBtn.dataset.action = 'remove';
    removeBtn.dataset.productId = String(item.id);
    removeBtn.setAttribute('aria-label', `Remove ${item.title} from cart`);
    removeBtn.textContent = 'Remove';

    top.append(title, removeBtn);

    const unitMinor = getItemUnitMinor(item);
    const pricing = document.createElement('div');
    pricing.className = 'cart-item-pricing';

    const unitPrice = document.createElement('span');
    unitPrice.textContent = `${formatMinorCurrency(unitMinor, state.currency)} each`;

    const lineTotal = document.createElement('span');
    lineTotal.className = 'cart-item-line-total';
    lineTotal.textContent = formatMinorCurrency(unitMinor * item.qty, state.currency);

    pricing.append(unitPrice, lineTotal);

    const controls = document.createElement('div');
    controls.className = 'cart-item-controls';

    const stepper = document.createElement('div');
    stepper.className = 'qty-stepper';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'qty-btn';
    decBtn.dataset.action = 'decrease';
    decBtn.dataset.productId = String(item.id);
    decBtn.setAttribute('aria-label', `Decrease quantity of ${item.title}`);
    decBtn.textContent = '−';

    const qtyText = document.createElement('span');
    qtyText.className = 'qty-value';
    qtyText.setAttribute('aria-label', `Quantity: ${item.qty}`);
    qtyText.textContent = String(item.qty);

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'qty-btn';
    incBtn.dataset.action = 'increase';
    incBtn.dataset.productId = String(item.id);
    incBtn.setAttribute('aria-label', `Increase quantity of ${item.title}`);
    incBtn.textContent = '+';

    stepper.append(decBtn, qtyText, incBtn);
    controls.append(stepper);

    info.append(top, pricing, controls);
    li.append(thumb, info);
    return li;
  }

  function renderCart(cartItems = getCart()) {
    const summary = calculateEstimatedCartTotals(cartItems, {
      currency: state.currency,
      visitorCountryCode: state.visitorCountryCode,
      pricingRules: state.pricingRules,
    });
    const unitCount = getCartUnitCount(cartItems);

    if (dom.cartBadge) {
      dom.cartBadge.textContent = String(unitCount);
    }
    if (dom.cartToggleBtn) {
      dom.cartToggleBtn.setAttribute(
        'aria-label',
        `Open shopping cart, ${unitCount} ${unitCount === 1 ? 'item' : 'items'}`
      );
    }
    if (dom.cartDrawerCount) {
      dom.cartDrawerCount.textContent = `${unitCount} ${unitCount === 1 ? 'item' : 'items'}`;
    }

    const isEmpty = cartItems.length === 0;
    if (dom.cartEmptyState) dom.cartEmptyState.hidden = !isEmpty;
    if (dom.cartItemsList) dom.cartItemsList.hidden = isEmpty;
    if (dom.cartFooter) dom.cartFooter.hidden = isEmpty;
    if (dom.shippingProgress) dom.shippingProgress.hidden = isEmpty;

    if (isEmpty) {
      dom.cartItemsList?.replaceChildren();
      if (dom.checkoutOpenBtn) dom.checkoutOpenBtn.disabled = true;
      return summary;
    }

    if (dom.checkoutOpenBtn) dom.checkoutOpenBtn.disabled = false;

    if (dom.shippingProgress && dom.shippingProgressText && dom.shippingProgressFill) {
      if (summary.isDomestic && summary.freeShippingThresholdMinor) {
        const progressPct = Math.min(
          100,
          Math.round((summary.subtotalMinor / summary.freeShippingThresholdMinor) * 100)
        );
        dom.shippingProgressFill.style.width = `${progressPct}%`;
        if (summary.qualifiesForFreeShipping) {
          dom.shippingProgressText.textContent = 'You unlocked complimentary domestic shipping!';
          dom.shippingProgressFill.classList.add('is-unlocked');
        } else {
          dom.shippingProgressText.textContent = `Add ${formatMinorCurrency(summary.amountToFreeShippingMinor, state.currency)} more for complimentary Bangladesh shipping`;
          dom.shippingProgressFill.classList.remove('is-unlocked');
        }
      } else {
        const weightKg = (summary.totalWeightGrams / 1000).toFixed(2);
        dom.shippingProgressFill.style.width = '100%';
        dom.shippingProgressFill.classList.remove('is-unlocked');
        dom.shippingProgressText.textContent = `Estimated International Air · Package Weight: ${weightKg} kg`;
      }
    }

    const fragment = document.createDocumentFragment();
    for (const item of cartItems) {
      fragment.appendChild(createCartItemElement(item));
    }
    dom.cartItemsList?.replaceChildren(fragment);

    const taxPctLabel = (summary.taxRateBps / 100).toFixed(summary.taxRateBps % 100 === 0 ? 0 : 2);
    if (dom.cartTaxLabel) {
      dom.cartTaxLabel.textContent = summary.isDomestic
        ? `Estimated Tax (${taxPctLabel}% VAT)`
        : `Estimated Export Tax (${taxPctLabel}%)`;
    }
    if (dom.cartShippingLabel) {
      dom.cartShippingLabel.textContent = summary.isDomestic
        ? 'Estimated Domestic Delivery'
        : 'Estimated International Air';
    }

    if (dom.cartSubtotal) dom.cartSubtotal.textContent = summary.formattedSubtotal;
    if (dom.cartTax) dom.cartTax.textContent = summary.formattedTax;
    if (dom.cartShipping) dom.cartShipping.textContent = summary.formattedShipping;
    if (dom.cartGrandTotal) dom.cartGrandTotal.textContent = summary.formattedTotal;
    if (dom.cartSimNote) {
      dom.cartSimNote.textContent =
        'Simulation Mode — No Real Money Transferred. Complete demo checkout to test regional methods.';
    }

    return summary;
  }

  /* ========================================================================
     Overlay Controller (Focus Trap + Inert + Backdrop + Escape)
     ======================================================================== */

  function getOverlayNodes(type) {
    switch (type) {
      case 'cart':
        return { panel: dom.cartDrawer, backdrop: dom.cartBackdrop, focusTarget: dom.cartCloseBtn };
      case 'checkout':
        return {
          panel: dom.checkoutModal,
          backdrop: dom.modalBackdrop,
          focusTarget:
            state.checkoutStage === 'confirmed' ? dom.checkoutReturnBtn : dom.checkoutCloseBtn,
        };
      case 'product':
        return {
          panel: dom.productModal,
          backdrop: dom.modalBackdrop,
          focusTarget: dom.productModalCloseBtn,
        };
      default:
        return null;
    }
  }

  function revealOverlay(panel, backdrop) {
    if (!panel || !backdrop) return;
    const clearPanelTimer = hideTimers.get(panel);
    if (clearPanelTimer) {
      clearTimeout(clearPanelTimer);
      hideTimers.delete(panel);
    }
    const clearBackdropTimer = hideTimers.get(backdrop);
    if (clearBackdropTimer) {
      clearTimeout(clearBackdropTimer);
      hideTimers.delete(backdrop);
    }

    backdrop.hidden = false;
    panel.hidden = false;
    panel.setAttribute('aria-hidden', 'false');
    void panel.offsetWidth;

    backdrop.classList.add('is-open');
    panel.classList.add('is-open');
  }

  function hideOverlay(panel, backdrop) {
    if (!panel || !backdrop) return;
    backdrop.classList.remove('is-open');
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');

    const timer = setTimeout(() => {
      if (!panel.classList.contains('is-open')) {
        panel.hidden = true;
      }
      if (!backdrop.classList.contains('is-open')) {
        backdrop.hidden = true;
      }
    }, 310);

    hideTimers.set(panel, timer);
    hideTimers.set(backdrop, timer);
  }

  function setBackgroundLocked(locked) {
    setBackgroundShellLocked(locked, dom.appShell);
  }

  function openOverlay(type, { preserveTriggerFocus = true } = {}) {
    if (state.activeOverlay === type) {
      return;
    }

    if (state.activeOverlay === 'none' && preserveTriggerFocus) {
      state.lastFocusedElement =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    if (state.activeOverlay !== 'none') {
      const previous = getOverlayNodes(state.activeOverlay);
      if (previous) {
        hideOverlay(previous.panel, previous.backdrop);
        if (state.activeOverlay === 'cart' && dom.cartToggleBtn) {
          dom.cartToggleBtn.setAttribute('aria-expanded', 'false');
        }
      }
    }

    const next = getOverlayNodes(type);
    if (!next?.panel) {
      return;
    }

    state.activeOverlay = type;
    setBackgroundLocked(true);
    revealOverlay(next.panel, next.backdrop);

    if (type === 'cart' && dom.cartToggleBtn) {
      dom.cartToggleBtn.setAttribute('aria-expanded', 'true');
    }

    requestAnimationFrame(() => {
      next.focusTarget?.focus();
    });
  }

  function closeActiveOverlay({ restoreFocus = true } = {}) {
    if (state.activeOverlay === 'none') {
      return;
    }

    const current = getOverlayNodes(state.activeOverlay);
    if (current) {
      hideOverlay(current.panel, current.backdrop);
      if (state.activeOverlay === 'cart' && dom.cartToggleBtn) {
        dom.cartToggleBtn.setAttribute('aria-expanded', 'false');
      }
    }

    state.activeOverlay = 'none';
    setBackgroundLocked(false);

    if (restoreFocus && state.lastFocusedElement && state.lastFocusedElement.isConnected) {
      const target = state.lastFocusedElement;
      state.lastFocusedElement = null;
      requestAnimationFrame(() => target.focus());
    } else {
      state.lastFocusedElement = null;
    }
  }

  function handleOverlayKeydown(event) {
    if (state.activeOverlay === 'none') {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      closeActiveOverlay();
      return;
    }

    if (event.key !== 'Tab') {
      return;
    }

    const activeNodes = getOverlayNodes(state.activeOverlay);
    trapDialogTabKey(event, activeNodes?.panel);
  }

  async function openCheckoutPreviewModal() {
    const currentCart = getCart();
    const summary = calculateEstimatedCartTotals(currentCart, {
      currency: state.currency,
      visitorCountryCode: state.visitorCountryCode,
      pricingRules: state.pricingRules,
    });

    try {
      buildOrderSummary(currentCart, { itemCount: summary.itemCount });
    } catch {
      toast('Your cart is empty. Add products before checking out.', 'warning');
      return;
    }

    try {
      const runtime = await getSupabaseRuntime();
      if (runtime?.configured) {
        globalThis.location.href = buildPageHref('checkout.html');
        return;
      }
    } catch {
      // Fall back to offline client preview modal below
    }

    const checkoutNotice = dom.checkoutModal?.querySelector?.('.checkout-notice');
    if (checkoutNotice) {
      const host = String(globalThis.location?.hostname || '').toLowerCase();
      if (host === '127.0.0.1' || host === 'localhost') {
        const activateLink = document.createElement('a');
        activateLink.className = 'btn-link';
        activateLink.href = './checkout.html?local_config=1';
        activateLink.style.marginLeft = '0.35rem';
        activateLink.textContent = 'Connect Local Supabase (?local_config=1) for Live Demo COD & bKash ->';
        checkoutNotice.replaceChildren(
          Object.assign(document.createElement('strong'), { textContent: 'Offline Preview Notice: ' }),
          document.createTextNode('Local Supabase mode (?local_config=1) is not active yet. '),
          activateLink
        );
      }
    }

    state.checkoutStage = 'review';
    if (dom.checkoutReviewView) dom.checkoutReviewView.hidden = false;
    if (dom.checkoutSuccessView) dom.checkoutSuccessView.hidden = true;
    if (dom.checkoutItemCount) dom.checkoutItemCount.textContent = String(summary.itemCount);

    const fragment = document.createDocumentFragment();
    for (const item of currentCart) {
      const unitMinor = getItemUnitMinor(item);
      const li = document.createElement('li');
      li.className = 'checkout-item-row';

      const meta = document.createElement('div');
      meta.className = 'checkout-item-meta';

      const name = document.createElement('span');
      name.className = 'checkout-item-name';
      name.textContent = item.title;

      const qty = document.createElement('span');
      qty.className = 'checkout-item-qty';
      qty.textContent = `Qty ${item.qty} × ${formatMinorCurrency(unitMinor, state.currency)}`;

      meta.append(name, qty);

      const amount = document.createElement('span');
      amount.className = 'checkout-item-amount';
      amount.textContent = formatMinorCurrency(unitMinor * item.qty, state.currency);

      li.append(meta, amount);
      fragment.appendChild(li);
    }

    dom.checkoutItemsList?.replaceChildren(fragment);

    const taxPctLabel = (summary.taxRateBps / 100).toFixed(summary.taxRateBps % 100 === 0 ? 0 : 2);
    if (dom.checkoutTaxLabel) {
      dom.checkoutTaxLabel.textContent = summary.isDomestic
        ? `Estimated Tax (${taxPctLabel}% VAT)`
        : `Estimated Export Tax (${taxPctLabel}%)`;
    }
    if (dom.checkoutShippingLabel) {
      dom.checkoutShippingLabel.textContent = summary.isDomestic
        ? 'Estimated Domestic Delivery'
        : 'Estimated International Air';
    }

    if (dom.checkoutSubtotal) dom.checkoutSubtotal.textContent = summary.formattedSubtotal;
    if (dom.checkoutTax) dom.checkoutTax.textContent = summary.formattedTax;
    if (dom.checkoutShipping) dom.checkoutShipping.textContent = summary.formattedShipping;
    if (dom.checkoutGrandTotal) dom.checkoutGrandTotal.textContent = summary.formattedTotal;

    openOverlay('checkout', { preserveTriggerFocus: false });
  }

  function handleConfirmCheckoutPreview() {
    const currentCart = getCart();
    const previewSummary = calculateEstimatedCartTotals(currentCart, {
      currency: state.currency,
      visitorCountryCode: state.visitorCountryCode,
      pricingRules: state.pricingRules,
    });

    try {
      const receipt = processSimulatedCheckout({
        items: currentCart,
        calculateTotalFn: () => ({
          itemCount: previewSummary.itemCount,
          totalMinor: previewSummary.totalMinor,
        }),
        clearCartFn: clearCart,
      });

      if (typeof onCartCleared === 'function') {
        onCartCleared();
      }

      state.checkoutStage = 'confirmed';
      if (dom.checkoutReviewView) dom.checkoutReviewView.hidden = true;
      if (dom.checkoutSuccessView) dom.checkoutSuccessView.hidden = false;

      if (dom.checkoutOrderNumber) dom.checkoutOrderNumber.textContent = receipt.orderNumber;
      if (dom.checkoutConfirmedItems) {
        dom.checkoutConfirmedItems.textContent = `${receipt.totals.itemCount} ${
          receipt.totals.itemCount === 1 ? 'unit' : 'units'
        }`;
      }
      if (dom.checkoutConfirmedTotal) {
        dom.checkoutConfirmedTotal.textContent = formatMinorCurrency(
          previewSummary.totalMinor,
          state.currency
        );
      }

      requestAnimationFrame(() => {
        dom.checkoutReturnBtn?.focus();
      });
    } catch (error) {
      toast(error.message || 'Unable to process checkout preview.', 'warning');
    }
  }

  function bindShellEvents() {
    if (shellEventsBound) return;
    shellEventsBound = true;
    syncLocalConfigLinks();

    if (typeof sessionUnsubscribe === 'function') {
      sessionUnsubscribe();
    }
    sessionUnsubscribe = subscribeSession((snapshot) => {
      renderAuthHeader(snapshot);
    });

    const syncSignInLink = () => {
      if (dom.headerAuthLink) {
        dom.headerAuthLink.href = buildSignInHref();
      }
    };
    dom.headerAuthLink?.addEventListener('pointerenter', syncSignInLink);
    dom.headerAuthLink?.addEventListener('focus', syncSignInLink);

    dom.headerLogoutBtn?.addEventListener('click', async () => {
      if (dom.headerLogoutBtn.disabled) return;
      dom.headerLogoutBtn.disabled = true;
      const result = await signOutSession();
      dom.headerLogoutBtn.disabled = false;
      if (result.ok) {
        toast('Signed out of your AromaByte account.');
      } else {
        toast(result.error || 'Unable to sign out right now.', 'warning');
      }
    });

    dom.currencySelect?.addEventListener('change', (event) => {
      const next = saveManualCurrencyPreference(event.target.value);
      setPricingContext({ currency: next });
      if (typeof onCurrencyChange === 'function') {
        onCurrencyChange(next);
      }
      toast(`Display currency updated to ${next}`);
    });

    dom.cartToggleBtn?.addEventListener('click', () => openOverlay('cart'));
    dom.cartCloseBtn?.addEventListener('click', () => closeActiveOverlay());
    dom.cartContinueBtn?.addEventListener('click', () => closeActiveOverlay());
    dom.cartBackdrop?.addEventListener('click', () => closeActiveOverlay());

    dom.cartItemsList?.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action]');
      if (!btn) return;
      const productId = parseProductIdentifier(btn.dataset.productId);
      if (productId === null) return;

      let nextCart = getCart();
      switch (btn.dataset.action) {
        case 'increase':
          nextCart = updateQuantity(productId, 1);
          triggerBadgeBump();
          break;
        case 'decrease':
          nextCart = updateQuantity(productId, -1);
          triggerBadgeBump();
          break;
        case 'remove':
          nextCart = removeFromCart(productId);
          triggerBadgeBump();
          break;
        default:
          return;
      }

      if (typeof onCartMutated === 'function') {
        const updatedItem = nextCart.find((i) => String(i.id) === String(productId));
        onCartMutated(productId, updatedItem ? updatedItem.qty : 0);
      }
    });

    dom.cartClearBtn?.addEventListener('click', () => {
      clearCart();
      triggerBadgeBump();
      if (typeof onCartCleared === 'function') {
        onCartCleared();
      }
      toast('Shopping cart cleared');
    });

    dom.checkoutOpenBtn?.addEventListener('click', openCheckoutPreviewModal);
    dom.checkoutBackBtn?.addEventListener('click', () =>
      openOverlay('cart', { preserveTriggerFocus: false })
    );
    dom.checkoutConfirmBtn?.addEventListener('click', handleConfirmCheckoutPreview);
    dom.checkoutCloseBtn?.addEventListener('click', () => closeActiveOverlay());
    dom.checkoutReturnBtn?.addEventListener('click', () => closeActiveOverlay());

    dom.productModalCloseBtn?.addEventListener('click', () => closeActiveOverlay());
    dom.modalBackdrop?.addEventListener('click', () => closeActiveOverlay());
    document.addEventListener('keydown', handleOverlayKeydown);

    if (typeof onQuickViewAction === 'function') {
      dom.productModal?.addEventListener('click', onQuickViewAction);
    }
  }

  return {
    bindShellEvents,
    renderAuthHeader,
    setPricingContext,
    renderCart,
    openOverlay,
    closeActiveOverlay,
    triggerBadgeBump,
    toast,
    formatProductPrice(product) {
      return formatItemPrice(product);
    },
    getCurrency() {
      return state.currency;
    },
    getPricingState() {
      return {
        currency: state.currency,
        visitorCountryCode: state.visitorCountryCode,
        pricingRules: state.pricingRules,
      };
    },
  };
}
