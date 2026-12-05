import { fetchCatalogData } from './api.js';
import {
  clearCart,
  getCart,
  initCart,
  reconcileCartWithCatalog,
  replaceCartItems,
} from './cart.js';
import { syncGuestCartWithDatabase, clearDatabaseCart } from './services/cart-sync.js';
import {
  fetchActiveShippingMethods,
  fetchCustomerAddresses,
  fetchServerOrderPricingQuote,
  findCartStockIssues,
  resolveOrderCurrencyForCountry,
  saveCustomerAddress,
  SHIPPING_COUNTRIES,
  summarizeCartForServerQuote,
  updateCustomerAddress,
} from './services/checkout-service.js';
import {
  cancelCustomerOrder,
  createOrderWithDemoPayment,
  formatCheckoutRpcError,
  generateIdempotencyKey,
  getEligiblePaymentMethods,
  initiateDemoPayment,
  SIMULATION_NOTICE,
} from './services/demo-payment-service.js';
import {
  initSessionManager,
  signOutSession,
  subscribeSession,
} from './services/session-manager.js';
import { getSupabaseRuntime } from './services/supabase-client.js';
import {
  createDemoPaymentModalController,
  renderSimulatedReceiptCard,
} from './ui/demo-payment-modal.js';
import { showToast } from './ui/dom.js';
import { buildStorePageHref, formatMinorCurrency } from './utils.js';

const state = {
  runtime: null,
  session: null,
  catalogProducts: [],
  cartItems: [],
  stockIssues: [],
  addresses: [],
  selectedAddressId: '',
  editingAddressId: '',
  shippingMethods: [],
  selectedShippingMethodId: '',
  selectedPaymentChannel: 'cod',
  currency: 'BDT',
  quote: null,
  orderIdempotencyKey: '',
  activeOrder: null,
  lastTxRef: '',
  isSubmitting: false,
};

let dom = {};
let demoPaymentModal = null;

function isLocalHostname() {
  const h = String(globalThis.location?.hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost';
}

function buildPageLink(pageFile, queryParams = '') {
  return buildStorePageHref(pageFile, queryParams);
}

function queryDom() {
  return {
    brandLink: document.getElementById('checkout-brand-link'),
    storeLink: document.getElementById('checkout-store-link'),
    ordersNavLink: document.getElementById('checkout-orders-nav-link'),
    accountLink: document.getElementById('checkout-account-link'),
    adminLink: document.getElementById('checkout-admin-link'),
    signinNavLink: document.getElementById('checkout-signin-nav-link'),
    signoutBtn: document.getElementById('checkout-signout-btn'),
    statusBox: document.getElementById('checkout-status-box'),
    feedbackBanner: document.getElementById('checkout-feedback-banner'),
    submitError: document.getElementById('checkout-submit-error'),
    workspace: document.getElementById('checkout-workspace'),
    addressList: document.getElementById('address-list'),
    toggleNewAddressBtn: document.getElementById('toggle-new-address-btn'),
    newAddressForm: document.getElementById('new-address-form'),
    addrLabel: document.getElementById('addr-label'),
    addrRecipient: document.getElementById('addr-recipient'),
    addrPhone: document.getElementById('addr-phone'),
    addrCountry: document.getElementById('addr-country'),
    addrLine1: document.getElementById('addr-line1'),
    addrArea: document.getElementById('addr-area'),
    addrCity: document.getElementById('addr-city'),
    addrPostal: document.getElementById('addr-postal'),
    saveAddressBtn: document.getElementById('save-address-btn'),
    cancelAddressBtn: document.getElementById('cancel-address-btn'),
    shippingMethodList: document.getElementById('shipping-method-list'),
    zoneBadge: document.getElementById('checkout-zone-badge'),
    paymentRegionNote: document.getElementById('payment-region-note'),
    paymentMethodList: document.getElementById('payment-method-list'),
    customerNote: document.getElementById('checkout-customer-note'),
    summaryCurrencyTag: document.getElementById('summary-currency-tag'),
    summaryItemsList: document.getElementById('summary-items-list'),
    summarySubtotal: document.getElementById('summary-subtotal'),
    summaryTaxLabel: document.getElementById('summary-tax-label'),
    summaryTax: document.getElementById('summary-tax'),
    summaryShippingLabel: document.getElementById('summary-shipping-label'),
    summaryShipping: document.getElementById('summary-shipping'),
    discountRow: document.getElementById('checkout-discount-row'),
    summaryDiscount: document.getElementById('summary-discount'),
    summaryTotal: document.getElementById('summary-total'),
    summaryEtaNote: document.getElementById('summary-eta-note'),
    placeOrderBtn: document.getElementById('place-order-btn'),
    retrySection: document.getElementById('checkout-retry-section'),
    retryTitle: document.getElementById('retry-title'),
    retryMessage: document.getElementById('retry-message'),
    retryReceiptSlot: document.getElementById('retry-receipt-slot'),
    retryChannelSelect: document.getElementById('retry-payment-channel-select'),
    retryDemoPaymentBtn: document.getElementById('retry-demo-payment-btn'),
    cancelPendingOrderBtn: document.getElementById('cancel-pending-order-btn'),
    retryViewOrdersLink: document.getElementById('retry-view-orders-link'),
    receiptSection: document.getElementById('checkout-receipt-section'),
    receiptHeading: document.getElementById('receipt-heading'),
    receiptSubtitle: document.getElementById('receipt-subtitle'),
    receiptSlot: document.getElementById('checkout-receipt-slot'),
    receiptOrdersLink: document.getElementById('receipt-orders-link'),
    receiptStoreLink: document.getElementById('receipt-store-link'),
    toastRegion: document.getElementById('toast-region'),
  };
}

function setError(message, err = null) {
  if (err) {
    console.error('[AromaByte Checkout]', err);
  }
  const cleanMsg = String(message || '').trim();
  if (dom.feedbackBanner) {
    dom.feedbackBanner.textContent = cleanMsg;
    dom.feedbackBanner.hidden = !cleanMsg;
  }
  if (dom.submitError) {
    dom.submitError.textContent = cleanMsg;
    dom.submitError.hidden = !cleanMsg;
  }
  if (cleanMsg) {
    const targetBanner = !dom.workspace?.hidden && dom.submitError ? dom.submitError : dom.feedbackBanner;
    targetBanner?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }
}

function showStatusCard(
  title,
  message,
  actionHref = './index.html',
  actionLabel = 'Return to Storefront',
  secondaryAction = null
) {
  if (!dom.statusBox) return;
  const h = document.createElement('h2');
  h.className = 'section-card-title';
  h.textContent = title;
  const p = document.createElement('p');
  p.className = 'page-subtitle';
  p.style.margin = '0.5rem 0 1rem';
  p.textContent = message;
  const controls = document.createElement('div');
  controls.className = 'inline-controls';
  const a = document.createElement('a');
  a.className = 'btn btn-primary';
  a.href = actionHref;
  a.textContent = actionLabel;
  controls.appendChild(a);
  if (secondaryAction?.href && secondaryAction?.label) {
    const sec = document.createElement('a');
    sec.className = 'btn btn-secondary';
    sec.href = secondaryAction.href;
    sec.textContent = secondaryAction.label;
    controls.appendChild(sec);
  }
  dom.statusBox.replaceChildren(h, p, controls);
  dom.statusBox.hidden = false;
}

function getSelectedAddress() {
  return state.addresses.find((a) => a.id === state.selectedAddressId) || null;
}

function getSelectedShippingMethod() {
  return state.shippingMethods.find((m) => m.id === state.selectedShippingMethodId) || null;
}

function resetIdempotencyKey() {
  state.orderIdempotencyKey = generateIdempotencyKey('ord');
}

function renderAddresses() {
  if (!dom.addressList) return;
  if (state.addresses.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'choice-card-meta';
    empty.textContent = 'No saved shipping addresses yet. Add a shipping address below to compute shipping & payment methods.';
    dom.addressList.replaceChildren(empty);
    if (dom.newAddressForm) dom.newAddressForm.hidden = false;
    return;
  }

  const frag = document.createDocumentFragment();
  for (const addr of state.addresses) {
    const selected = addr.id === state.selectedAddressId;
    const label = document.createElement('label');
    label.className = selected ? 'choice-card is-selected' : 'choice-card';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'selectedAddress';
    radio.value = addr.id;
    radio.checked = selected;

    const body = document.createElement('div');
    body.className = 'choice-card-body';

    const top = document.createElement('div');
    top.className = 'choice-card-top';
    const title = document.createElement('span');
    title.className = 'choice-card-title';
    title.textContent = `${addr.label} · ${addr.recipient_name}`;

    const badges = document.createElement('div');
    badges.className = 'inline-controls';
    const countryBadge = document.createElement('span');
    countryBadge.className = 'section-step-tag';
    countryBadge.textContent = `${addr.country_code} · ${addr.country_code === 'BD' ? 'BDT' : 'USD'}`;

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn-link';
    editBtn.dataset.editAddressId = addr.id;
    editBtn.textContent = 'Edit';

    badges.append(countryBadge, editBtn);
    top.append(title, badges);

    const meta = document.createElement('span');
    meta.className = 'choice-card-meta';
    meta.textContent = `${addr.line1}${addr.area ? `, ${addr.area}` : ''}, ${addr.city} ${addr.postal_code} · ${addr.phone}`;

    body.append(top, meta);
    label.append(radio, body);
    frag.appendChild(label);
  }
  dom.addressList.replaceChildren(frag);
}

function renderShippingMethods() {
  if (!dom.shippingMethodList) return;
  if (state.shippingMethods.length === 0) {
    const p = document.createElement('p');
    p.className = 'choice-card-meta';
    p.textContent = 'Select or save a shipping address to load courier rates.';
    dom.shippingMethodList.replaceChildren(p);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const method of state.shippingMethods) {
    const selected = method.id === state.selectedShippingMethodId;
    const label = document.createElement('label');
    label.className = selected ? 'choice-card is-selected' : 'choice-card';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'selectedShippingMethod';
    radio.value = method.id;
    radio.checked = selected;

    const body = document.createElement('div');
    body.className = 'choice-card-body';

    const top = document.createElement('div');
    top.className = 'choice-card-top';
    const title = document.createElement('span');
    title.className = 'choice-card-title';
    title.textContent = method.name;
    const tag = document.createElement('span');
    tag.className = 'section-step-tag';
    tag.textContent = method.supports_cod ? 'COD Eligible' : 'Prepaid / Demo Online Only';
    top.append(title, tag);

    const meta = document.createElement('span');
    meta.className = 'choice-card-meta';
    meta.textContent = method.description || `${method.transport_mode.toUpperCase()} (${method.service_tier})`;

    body.append(top, meta);
    label.append(radio, body);
    frag.appendChild(label);
  }
  dom.shippingMethodList.replaceChildren(frag);
}

function renderPaymentMethods() {
  if (!dom.paymentMethodList) return;
  const address = getSelectedAddress();
  const method = getSelectedShippingMethod();
  const countryCode = address?.country_code || 'BD';
  const currency = resolveOrderCurrencyForCountry(countryCode);
  const supportsCod = method ? Boolean(method.supports_cod) : countryCode === 'BD';

  const eligible = getEligiblePaymentMethods({ countryCode, currency, supportsCod });
  if (!eligible.some((m) => m.channel === state.selectedPaymentChannel)) {
    state.selectedPaymentChannel = eligible[0]?.channel || 'visa';
  }

  if (dom.paymentRegionNote) {
    dom.paymentRegionNote.textContent =
      countryCode === 'BD' && currency === 'BDT'
        ? 'Bangladesh (BDT) eligible demo methods: COD, bKash, Nagad, Rocket, Visa, and Mastercard.'
        : 'International (USD) eligible demo methods: Visa and Mastercard only (COD, bKash, Nagad, and Rocket are unavailable internationally).';
  }

  const frag = document.createDocumentFragment();
  for (const option of eligible) {
    const selected = option.channel === state.selectedPaymentChannel;
    const label = document.createElement('label');
    label.className = selected ? 'choice-card is-selected' : 'choice-card';
    label.dataset.paymentChannel = option.channel;

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'selectedPaymentChannel';
    radio.value = option.channel;
    radio.checked = selected;

    const body = document.createElement('div');
    body.className = 'choice-card-body';

    const top = document.createElement('div');
    top.className = 'choice-card-top';
    const title = document.createElement('span');
    title.className = 'choice-card-title';
    title.textContent = option.name;

    const pill = document.createElement('span');
    pill.className = 'provider-pill';
    pill.style.backgroundColor = option.accent;
    pill.textContent = option.channel.toUpperCase();
    top.append(title, pill);

    const meta = document.createElement('span');
    meta.className = 'choice-card-meta';
    meta.textContent = option.subtitle;

    body.append(top, meta);
    label.append(radio, body);
    frag.appendChild(label);
  }
  dom.paymentMethodList.replaceChildren(frag);

  if (dom.placeOrderBtn) {
    dom.placeOrderBtn.textContent =
      state.selectedPaymentChannel === 'cod'
        ? 'Place Demo COD Order'
        : `Create Order & Open ${getSelectedMethodTitle()} Demo`;
  }
}

function getSelectedMethodTitle() {
  const map = {
    cod: 'COD',
    bkash: 'bKash',
    nagad: 'Nagad',
    rocket: 'Rocket',
    visa: 'Visa',
    mastercard: 'Mastercard',
  };
  return map[state.selectedPaymentChannel] || 'Payment';
}

function renderSummary() {
  if (!dom.summaryItemsList) return;
  const address = getSelectedAddress();
  const countryCode = address?.country_code || 'BD';
  state.currency = resolveOrderCurrencyForCountry(countryCode);

  if (dom.summaryCurrencyTag) dom.summaryCurrencyTag.textContent = state.currency;

  const summary = summarizeCartForServerQuote(state.cartItems, state.currency);
  const frag = document.createDocumentFragment();
  for (const item of state.cartItems) {
    const li = document.createElement('li');
    li.className = 'summary-item';

    const left = document.createElement('div');
    const title = document.createElement('span');
    title.className = 'summary-item-title';
    title.textContent = item.title;
    const sub = document.createElement('span');
    sub.className = 'summary-item-sub';
    sub.textContent = `Qty ${item.qty}`;
    left.append(title, sub);

    const unitSummary = summarizeCartForServerQuote([item], state.currency);
    const right = document.createElement('strong');
    right.textContent = formatMinorCurrency(unitSummary.subtotalMinor, state.currency);

    li.append(left, right);
    frag.appendChild(li);
  }
  dom.summaryItemsList.replaceChildren(frag);

  const quote = state.quote;
  const subtotalMinor = quote?.subtotal_minor ?? summary.subtotalMinor;
  const taxMinor = quote?.tax_minor ?? 0;
  const shippingMinor = quote?.shipping_minor ?? 0;
  const discountMinor = quote?.discount_minor ?? 0;
  const totalMinor = quote?.total_minor ?? subtotalMinor + taxMinor + shippingMinor - discountMinor;

  if (dom.summarySubtotal) dom.summarySubtotal.textContent = formatMinorCurrency(subtotalMinor, state.currency);
  if (dom.summaryTax) dom.summaryTax.textContent = formatMinorCurrency(taxMinor, state.currency);
  if (dom.summaryShipping) dom.summaryShipping.textContent = formatMinorCurrency(shippingMinor, state.currency);
  if (dom.discountRow && dom.summaryDiscount) {
    dom.discountRow.hidden = discountMinor <= 0;
    dom.summaryDiscount.textContent = `-${formatMinorCurrency(discountMinor, state.currency)}`;
  }
  if (dom.summaryTotal) dom.summaryTotal.textContent = formatMinorCurrency(totalMinor, state.currency);

  const sq = quote?.shipping_quote;
  if (dom.zoneBadge) {
    dom.zoneBadge.textContent = sq?.zone_name || (countryCode === 'BD' ? 'Bangladesh Domestic' : 'International Air');
  }
  if (dom.summaryEtaNote) {
    dom.summaryEtaNote.textContent = sq
      ? `Estimated delivery: ${sq.estimated_min_days}–${sq.estimated_max_days} business days via ${sq.method_name}`
      : 'Save or select an address to view authoritative shipping quote.';
  }

  state.stockIssues = findCartStockIssues(state.cartItems, state.catalogProducts);
  if (state.stockIssues.length > 0) {
    setError(state.stockIssues[0].message);
  }
  if (dom.placeOrderBtn && !state.isSubmitting) {
    dom.placeOrderBtn.disabled = state.stockIssues.length > 0;
  }
}

async function refreshShippingAndQuote() {
  const client = state.runtime?.client;
  const address = getSelectedAddress();
  if (!client || !address) {
    state.shippingMethods = [];
    state.quote = null;
    renderShippingMethods();
    renderPaymentMethods();
    renderSummary();
    return;
  }

  state.currency = resolveOrderCurrencyForCountry(address.country_code);
  try {
    state.shippingMethods = await fetchActiveShippingMethods({
      client,
      countryCode: address.country_code,
    });
  } catch (err) {
    setError(err?.message || 'Unable to load shipping methods for destination.', err);
    state.shippingMethods = [];
  }

  if (!state.shippingMethods.some((m) => m.id === state.selectedShippingMethodId)) {
    state.selectedShippingMethodId = state.shippingMethods[0]?.id || '';
  }

  const cartSummary = summarizeCartForServerQuote(state.cartItems, state.currency);
  try {
    state.quote = await fetchServerOrderPricingQuote({
      client,
      subtotalMinor: cartSummary.subtotalMinor,
      currency: state.currency,
      countryCode: address.country_code,
      city: address.city,
      shippingMethodId: state.selectedShippingMethodId || null,
      totalWeightGrams: cartSummary.totalWeightGrams,
      hasOversized: cartSummary.hasOversized,
    });
  } catch (err) {
    setError(err?.message || 'Unable to compute shipping quote for selected destination.', err);
    state.quote = null;
  }

  renderShippingMethods();
  renderPaymentMethods();
  renderSummary();
}

function showFinalReceipt(receiptData, headingText, subtitleText) {
  dom.workspace.hidden = true;
  dom.retrySection.hidden = true;
  dom.receiptSection.hidden = false;
  if (dom.receiptHeading) dom.receiptHeading.textContent = headingText;
  if (dom.receiptSubtitle) dom.receiptSubtitle.textContent = subtitleText;
  renderSimulatedReceiptCard(dom.receiptSlot, receiptData);
  const orderNum = encodeURIComponent(receiptData.orderNumber || receiptData.order_number || '');
  if (dom.receiptOrdersLink) {
    dom.receiptOrdersLink.href = `${buildPageLink('orders.html')}${orderNum ? `#order/${orderNum}` : ''}`;
  }
  if (dom.receiptStoreLink) dom.receiptStoreLink.href = buildPageLink('index.html');
}

function showRetryOutcome(result, initiationError = null) {
  dom.workspace.hidden = true;
  dom.receiptSection.hidden = true;
  dom.retrySection.hidden = false;

  const isFailed = result.outcome === 'failed' || result.payment_status === 'failed';
  const isInitiationError = Boolean(initiationError);
  const methodLabel = getSelectedMethodTitle();

  if (dom.retryTitle) {
    if (isInitiationError) {
      dom.retryTitle.textContent = `Order Created — ${methodLabel} Demo Window Could Not Open`;
    } else {
      dom.retryTitle.textContent = isFailed ? 'Simulated Payment Failed' : 'Simulated Payment Cancelled';
    }
  }
  if (dom.retryMessage) {
    if (isInitiationError) {
      dom.retryMessage.textContent =
        'Your order has been reserved safely in pending payment status, but starting the demo payment session failed. Retry opening the payment simulator below or cancel the pending order to restore stock.';
    } else {
      dom.retryMessage.textContent = isFailed
        ? 'The demo provider returned a simulated failure. Your order remains awaiting payment so you may retry or cancel and restore stock.'
        : 'You cancelled the simulated payment screen. Your order remains reserved in pending payment status until you retry or cancel.';
    }
  }
  if (dom.retryChannelSelect) {
    const addr = getSelectedAddress();
    const countryCode = addr?.country_code || 'BD';
    const orderCurrency = result.currency || state.currency;
    const onlineEligible = getEligiblePaymentMethods({
      countryCode,
      currency: orderCurrency,
      supportsCod: false,
    }).filter((m) => m.method === 'online');
    const frag = document.createDocumentFragment();
    for (const optMeta of onlineEligible) {
      const opt = document.createElement('option');
      opt.value = optMeta.channel;
      opt.textContent = optMeta.name;
      if (optMeta.channel === (result.payment_channel || state.selectedPaymentChannel)) {
        opt.selected = true;
      }
      frag.appendChild(opt);
    }
    dom.retryChannelSelect.replaceChildren(frag);
    dom.retryChannelSelect.hidden = onlineEligible.length === 0;
  }
  if (dom.retryDemoPaymentBtn) {
    dom.retryDemoPaymentBtn.textContent = `Retry ${methodLabel} Demo Payment`;
  }
  renderSimulatedReceiptCard(dom.retryReceiptSlot, result);
  if (dom.retryViewOrdersLink) {
    dom.retryViewOrdersLink.href = `${buildPageLink('orders.html')}#order/${encodeURIComponent(result.order_number || '')}`;
  }
}

async function startOnlineDemoPaymentForOrder(orderData) {
  const txSession = await initiateDemoPayment({
    client: state.runtime.client,
    orderId: orderData.order_id,
    paymentChannel: orderData.payment_channel || state.selectedPaymentChannel,
  });
  state.lastTxRef = txSession.transaction_ref;

  demoPaymentModal.open({
    client: state.runtime.client,
    session: {
      orderId: txSession.order_id,
      orderNumber: txSession.order_number,
      transactionRef: txSession.transaction_ref,
      paymentChannel: txSession.payment_channel,
      currency: txSession.currency,
      amountMinor: txSession.amount_minor,
      completeKey: generateIdempotencyKey('done'),
    },
    onCompleted: (result) => {
      if (result.payment_status === 'paid' || result.outcome === 'succeeded') {
        showFinalReceipt(
          result,
          'Simulated Payment Confirmed!',
          `Order ${result.order_number} recorded under ${SIMULATION_NOTICE}`
        );
        showToast(dom.toastRegion, 'Simulated payment recorded successfully.');
      } else {
        showRetryOutcome(result);
      }
    },
  });
}

function finalizeCartClearAfterOrder() {
  clearCart();
  state.cartItems = [];
  if (state.runtime?.client && state.session?.user?.id) {
    clearDatabaseCart({
      client: state.runtime.client,
      userId: state.session.user.id,
    }).catch((err) => {
      console.warn('[AromaByte Checkout] Background DB cart cleanup notice:', err?.message || err);
    });
  }
}

async function handlePlaceOrder() {
  if (state.isSubmitting) return;

  if (state.activeOrder?.order_id) {
    setError('');
    state.isSubmitting = true;
    try {
      await startOnlineDemoPaymentForOrder(state.activeOrder);
    } catch (err) {
      setError(formatCheckoutRpcError(err, 'Unable to open simulated payment modal.'), err);
      showRetryOutcome(
        {
          order_id: state.activeOrder.order_id,
          order_number: state.activeOrder.order_number,
          payment_channel: state.activeOrder.payment_channel || state.selectedPaymentChannel,
          payment_method: state.activeOrder.payment_method || 'online',
          payment_status: state.activeOrder.payment_status || 'pending',
          order_status: state.activeOrder.status || 'pending_payment',
          currency: state.activeOrder.currency || state.currency,
          amount_minor: state.activeOrder.total_minor || 0,
          outcome: 'pending',
        },
        err
      );
    } finally {
      state.isSubmitting = false;
    }
    return;
  }

  const address = getSelectedAddress();
  if (!address) {
    if (dom.newAddressForm) {
      dom.newAddressForm.hidden = false;
      dom.newAddressForm.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
    dom.addrRecipient?.focus?.();
    setError('Please save or select a shipping address before placing an order.');
    return;
  }

  const stockIssues = findCartStockIssues(state.cartItems, state.catalogProducts);
  if (stockIssues.length > 0) {
    setError(stockIssues[0].message);
    return;
  }

  const cartSummary = summarizeCartForServerQuote(state.cartItems, state.currency);
  if (cartSummary.orderItemsPayload.length === 0) {
    setError('Your cart has no valid Supabase catalog items. Please return to the storefront.');
    return;
  }

  setError('');
  state.isSubmitting = true;
  if (dom.placeOrderBtn) {
    dom.placeOrderBtn.disabled = true;
    dom.placeOrderBtn.textContent = 'Creating Demo Order...';
  }

  let created = null;
  try {
    const channel = state.selectedPaymentChannel;
    created = await createOrderWithDemoPayment({
      client: state.runtime.client,
      addressId: address.id,
      paymentChannel: channel,
      shippingMethodId: state.selectedShippingMethodId || null,
      requestedCurrency: state.currency,
      customerNote: dom.customerNote?.value || '',
      items: cartSummary.orderItemsPayload,
      idempotencyKey: state.orderIdempotencyKey,
    });

    state.activeOrder = created;
    finalizeCartClearAfterOrder();

    if (created.payment_method === 'cod') {
      showFinalReceipt(
        {
          transaction_ref: created.transaction_ref || 'DEMO-COD-PENDING',
          order_number: created.order_number,
          payment_channel: 'cod',
          amount_minor: created.total_minor,
          currency: created.currency,
          payment_status: created.payment_status,
          order_status: created.status,
          created_at: new Date().toISOString(),
        },
        'Demo COD Order Confirmed!',
        `Order ${created.order_number} is confirmed with Cash on Delivery marked Pending / Uncollected (Demo).`
      );
      showToast(dom.toastRegion, 'Demo COD order created.');
      return;
    }

    await startOnlineDemoPaymentForOrder(created);
  } catch (err) {
    const friendly = formatCheckoutRpcError(err, 'Unable to create demo order.');
    setError(friendly, err);
    showToast(dom.toastRegion, friendly, 'warning');
    if (created?.order_id && created.payment_method !== 'cod') {
      showRetryOutcome(
        {
          order_id: created.order_id,
          order_number: created.order_number,
          payment_channel: created.payment_channel || state.selectedPaymentChannel,
          payment_method: created.payment_method || 'online',
          payment_status: created.payment_status || 'pending',
          order_status: created.status || 'pending_payment',
          currency: created.currency || state.currency,
          amount_minor: created.total_minor || 0,
          outcome: 'pending',
        },
        err
      );
    }
  } finally {
    state.isSubmitting = false;
    if (dom.placeOrderBtn) {
      dom.placeOrderBtn.disabled = state.stockIssues.length > 0;
      renderPaymentMethods();
    }
  }
}

function openCheckoutAddressFormForEdit(addr) {
  if (!dom.newAddressForm || !addr) return;
  state.editingAddressId = addr.id;
  dom.addrLabel.value = addr.label || 'Home';
  dom.addrRecipient.value = addr.recipient_name || '';
  dom.addrPhone.value = addr.phone || '';
  dom.addrCountry.value = addr.country_code || 'BD';
  dom.addrLine1.value = addr.line1 || '';
  dom.addrArea.value = addr.area || '';
  dom.addrCity.value = addr.city || '';
  dom.addrPostal.value = addr.postal_code || '';
  if (dom.saveAddressBtn) dom.saveAddressBtn.textContent = 'Update Address';
  dom.newAddressForm.hidden = false;
  dom.newAddressForm.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  dom.addrRecipient?.focus?.();
}

function bindEvents() {
  dom.addressList?.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit-address-id]');
    if (!editBtn) return;
    e.preventDefault();
    e.stopPropagation();
    const targetAddr = state.addresses.find((a) => a.id === editBtn.dataset.editAddressId);
    if (targetAddr) openCheckoutAddressFormForEdit(targetAddr);
  });

  dom.addressList?.addEventListener('change', (e) => {
    const radio = e.target.closest('input[name="selectedAddress"]');
    if (!radio) return;
    state.selectedAddressId = radio.value;
    resetIdempotencyKey();
    renderAddresses();
    refreshShippingAndQuote();
  });

  dom.shippingMethodList?.addEventListener('change', (e) => {
    const radio = e.target.closest('input[name="selectedShippingMethod"]');
    if (!radio) return;
    state.selectedShippingMethodId = radio.value;
    resetIdempotencyKey();
    refreshShippingAndQuote();
  });

  dom.paymentMethodList?.addEventListener('change', (e) => {
    const radio = e.target.closest('input[name="selectedPaymentChannel"]');
    if (!radio) return;
    state.selectedPaymentChannel = radio.value;
    renderPaymentMethods();
  });

  dom.toggleNewAddressBtn?.addEventListener('click', () => {
    state.editingAddressId = '';
    if (dom.saveAddressBtn) dom.saveAddressBtn.textContent = 'Save Address';
    if (dom.newAddressForm) {
      const opening = dom.newAddressForm.hidden;
      if (opening) {
        dom.newAddressForm.reset();
        dom.addrLabel.value = 'Home';
        if (state.session?.profile?.full_name) {
          dom.addrRecipient.value = state.session.profile.full_name;
        }
      }
      dom.newAddressForm.hidden = !opening;
    }
  });

  dom.cancelAddressBtn?.addEventListener('click', () => {
    state.editingAddressId = '';
    if (dom.saveAddressBtn) dom.saveAddressBtn.textContent = 'Save Address';
    if (dom.newAddressForm) dom.newAddressForm.hidden = true;
  });

  dom.newAddressForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setError('');
    if (dom.saveAddressBtn) dom.saveAddressBtn.disabled = true;
    const inputPayload = {
      label: dom.addrLabel.value,
      recipientName: dom.addrRecipient.value,
      phone: dom.addrPhone.value,
      countryCode: dom.addrCountry.value,
      line1: dom.addrLine1.value,
      area: dom.addrArea.value,
      city: dom.addrCity.value,
      postalCode: dom.addrPostal.value,
    };

    try {
      let saved;
      if (state.editingAddressId) {
        saved = await updateCustomerAddress({
          client: state.runtime.client,
          userId: state.session.user.id,
          addressId: state.editingAddressId,
          input: inputPayload,
          isDefault: true,
        });
        state.addresses = state.addresses.map((a) => (a.id === saved.id ? saved : { ...a, is_default: false }));
      } else {
        saved = await saveCustomerAddress({
          client: state.runtime.client,
          userId: state.session.user.id,
          input: inputPayload,
          isDefault: true,
        });
        state.addresses = [saved, ...state.addresses.map((a) => ({ ...a, is_default: false }))];
      }
      const wasEdit = Boolean(state.editingAddressId);
      state.editingAddressId = '';
      if (dom.saveAddressBtn) dom.saveAddressBtn.textContent = 'Save Address';
      state.selectedAddressId = saved.id;
      resetIdempotencyKey();
      dom.newAddressForm.reset();
      dom.addrLabel.value = 'Home';
      dom.newAddressForm.hidden = true;
      renderAddresses();
      await refreshShippingAndQuote();
      showToast(dom.toastRegion, wasEdit ? 'Shipping address updated.' : 'Shipping address saved.');
    } catch (err) {
      setError(err?.message || 'Unable to save shipping address.', err);
      const lower = String(err?.message || '').toLowerCase();
      if (lower.includes('recipient')) dom.addrRecipient?.focus?.();
      else if (lower.includes('phone')) dom.addrPhone?.focus?.();
      else if (lower.includes('street') || lower.includes('address line')) dom.addrLine1?.focus?.();
      else if (lower.includes('city')) dom.addrCity?.focus?.();
      else if (lower.includes('postal')) dom.addrPostal?.focus?.();
    } finally {
      if (dom.saveAddressBtn) dom.saveAddressBtn.disabled = false;
    }
  });

  dom.placeOrderBtn?.addEventListener('click', handlePlaceOrder);

  dom.retryDemoPaymentBtn?.addEventListener('click', async () => {
    if (!state.activeOrder || state.isSubmitting) return;
    setError('');
    state.isSubmitting = true;
    dom.retryDemoPaymentBtn.disabled = true;
    const chosenChannel = dom.retryChannelSelect?.value || state.activeOrder.payment_channel || state.selectedPaymentChannel;
    try {
      await startOnlineDemoPaymentForOrder({
        ...state.activeOrder,
        payment_channel: chosenChannel,
      });
    } catch (err) {
      setError(formatCheckoutRpcError(err, 'Unable to start a new demo payment attempt.'), err);
    } finally {
      state.isSubmitting = false;
      dom.retryDemoPaymentBtn.disabled = false;
    }
  });

  dom.cancelPendingOrderBtn?.addEventListener('click', async () => {
    if (!state.activeOrder || state.isSubmitting) return;
    setError('');
    state.isSubmitting = true;
    dom.cancelPendingOrderBtn.disabled = true;
    try {
      const res = await cancelCustomerOrder({
        client: state.runtime.client,
        orderId: state.activeOrder.order_id,
        reason: 'Cancelled by customer after simulated payment cancellation/failure.',
      });
      state.activeOrder = null;
      resetIdempotencyKey();
      dom.retrySection.hidden = true;
      showStatusCard(
        `Order ${res.order_number} Cancelled`,
        'Reserved product inventory has been restored. You can return to the storefront anytime.',
        buildPageLink('index.html'),
        'Return to Storefront'
      );
      showToast(dom.toastRegion, 'Order cancelled and inventory restored.');
    } catch (err) {
      setError(formatCheckoutRpcError(err, 'Unable to cancel order.'), err);
    } finally {
      state.isSubmitting = false;
      dom.cancelPendingOrderBtn.disabled = false;
    }
  });

  dom.signoutBtn?.addEventListener('click', async () => {
    await signOutSession();
    globalThis.location.href = buildPageLink('index.html');
  });
}

function populateCountryDropdown() {
  if (!dom.addrCountry) return;
  const frag = document.createDocumentFragment();
  for (const country of SHIPPING_COUNTRIES) {
    const opt = document.createElement('option');
    opt.value = country.code;
    opt.textContent = `${country.name} (${country.code})`;
    frag.appendChild(opt);
  }
  dom.addrCountry.replaceChildren(frag);
}

async function initCheckoutPage() {
  dom = queryDom();
  demoPaymentModal = createDemoPaymentModalController();
  populateCountryDropdown();
  bindEvents();

  if (dom.brandLink) dom.brandLink.href = buildPageLink('index.html');
  if (dom.storeLink) dom.storeLink.href = buildPageLink('index.html');
  if (dom.ordersNavLink) dom.ordersNavLink.href = buildPageLink('orders.html');
  if (dom.accountLink) dom.accountLink.href = buildPageLink('account.html');
  if (dom.adminLink) dom.adminLink.href = buildPageLink('admin.html');

  initCart();
  state.runtime = await getSupabaseRuntime();

  if (!state.runtime.configured || !state.runtime.client) {
    showStatusCard(
      'Supabase Backend Required for Persisted Demo Orders',
      'Live demo checkout requires connecting your Supabase project (?local_config=1). Offline cart simulation remains available on the storefront drawer.',
      isLocalHostname() ? './checkout.html?local_config=1' : buildPageLink('index.html'),
      isLocalHostname() ? 'Connect Local Supabase (?local_config=1)' : 'Back to Storefront',
      isLocalHostname() ? { href: buildPageLink('index.html'), label: 'Back to Storefront' } : null
    );
    return;
  }

  let sessionPromiseResolve;
  const firstSessionReady = new Promise((res) => {
    sessionPromiseResolve = res;
  });

  subscribeSession((snap) => {
    state.session = snap;
    const isAdmin =
      snap?.status === 'authenticated' &&
      snap?.profile?.role === 'admin' &&
      snap?.profile?.is_active !== false;
    if (dom.adminLink) dom.adminLink.hidden = !isAdmin;
    if (snap?.initialized) {
      sessionPromiseResolve(snap);
    }
  });

  const snap = await initSessionManager({ runtimeOverride: state.runtime });
  await firstSessionReady;

  if (snap.status !== 'authenticated' || !snap.user) {
    const authHref = `${buildPageLink('auth.html', `next=${encodeURIComponent(buildPageLink('checkout.html'))}`)}#login`;
    if (dom.signinNavLink) {
      dom.signinNavLink.hidden = false;
      dom.signinNavLink.href = authHref;
    }
    showStatusCard(
      'Sign In Required for Demo Checkout',
      'Please sign in to your verified customer account so your order, shipping quote, and DEMO payment receipts are saved securely.',
      authHref,
      'Sign In to Continue'
    );
    return;
  }

  if (dom.signoutBtn) dom.signoutBtn.hidden = false;

  try {
    const catalog = await fetchCatalogData({ supabaseClient: state.runtime.client });
    state.catalogProducts = catalog.products || [];
    reconcileCartWithCatalog(state.catalogProducts);

    try {
      const dbCart = await syncGuestCartWithDatabase({
        client: state.runtime.client,
        userId: snap.user.id,
        guestItems: getCart(),
      });
      if (Array.isArray(dbCart) && dbCart.length > 0) {
        replaceCartItems(dbCart);
      }
    } catch (err) {
      console.warn('[AromaByte Checkout] Cart sync warning:', err?.message || err);
    }

    state.cartItems = getCart();
    if (state.cartItems.length === 0) {
      showStatusCard(
        'Your Shopping Cart is Empty',
        'Add curated products from the AromaByte storefront before starting Demo Checkout.',
        buildPageLink('index.html'),
        'Browse Storefront'
      );
      return;
    }

    state.addresses = await fetchCustomerAddresses({
      client: state.runtime.client,
      userId: snap.user.id,
    });
    state.selectedAddressId = state.addresses[0]?.id || '';
    if (dom.addrRecipient && snap.profile?.full_name) {
      dom.addrRecipient.value = snap.profile.full_name;
    }

    resetIdempotencyKey();
    dom.statusBox.hidden = true;
    dom.workspace.hidden = false;
    renderAddresses();
    await refreshShippingAndQuote();
  } catch (err) {
    console.error('[AromaByte Checkout] Initialization failed:', err);
    showStatusCard(
      'Unable to Initialize Demo Checkout',
      err?.message || 'A network error prevented loading your catalog or shipping details.',
      buildPageLink('checkout.html'),
      'Retry Checkout',
      { href: buildPageLink('index.html'), label: 'Return to Storefront' }
    );
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCheckoutPage, { once: true });
  } else {
    initCheckoutPage();
  }
}
