import {
  adminAdvanceOrderStatus,
  adminFetchOrdersForManagement,
  adminSimulateCodCollection,
  cancelCustomerOrder,
  fetchCustomerOrdersWithDetails,
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  generateIdempotencyKey,
  getEligiblePaymentMethods,
  getPaymentMethodDisplay,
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
  activeTab: 'customer',
  orderFilter: 'all',
  adminFilter: 'cod_uncollected',
  customerOrders: [],
  adminOrders: [],
  selectedOrderNumber: '',
  isBusy: false,
};

let dom = {};
let demoPaymentModal = null;

function buildPageLink(pageFile, queryParams = '') {
  return buildStorePageHref(pageFile, queryParams);
}

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function queryDom() {
  return {
    brandLink: document.getElementById('orders-brand-link'),
    storeLink: document.getElementById('orders-store-link'),
    checkoutLink: document.getElementById('orders-checkout-link'),
    accountLink: document.getElementById('orders-account-link'),
    adminLink: document.getElementById('orders-admin-link'),
    fullAdminLink: document.getElementById('orders-full-admin-link'),
    signinLink: document.getElementById('orders-signin-link'),
    signoutBtn: document.getElementById('orders-signout-btn'),
    roleBadge: document.getElementById('orders-user-role-badge'),
    statusBox: document.getElementById('orders-status-box'),
    feedback: document.getElementById('orders-feedback'),
    workspace: document.getElementById('orders-workspace'),
    tabCustomerBtn: document.getElementById('tab-customer-orders'),
    tabAdminBtn: document.getElementById('tab-admin-cod'),
    panelCustomer: document.getElementById('panel-customer-orders'),
    panelAdmin: document.getElementById('panel-admin-cod'),
    filterChips: document.getElementById('orders-filter-chips'),
    ordersCount: document.getElementById('customer-orders-count'),
    refreshBtn: document.getElementById('refresh-orders-btn'),
    ordersList: document.getElementById('customer-orders-list'),
    orderDetail: document.getElementById('customer-order-detail'),
    adminFilters: document.getElementById('admin-order-filters'),
    adminOrdersList: document.getElementById('admin-orders-list'),
    toastRegion: document.getElementById('toast-region'),
  };
}

function setError(message) {
  if (!dom.feedback) return;
  dom.feedback.textContent = message || '';
  dom.feedback.hidden = !message;
}

function showStatusCard(title, message, actionHref, actionLabel) {
  if (!dom.statusBox) return;
  const h = el('h2', 'section-card-title', title);
  const p = el('p', 'page-subtitle', message);
  p.style.margin = '0.5rem 0 1rem';
  const a = el('a', 'btn btn-primary', actionLabel);
  a.href = actionHref;
  dom.statusBox.replaceChildren(h, p, a);
  dom.statusBox.hidden = false;
}

function statusBadgeClass(paymentStatus) {
  if (paymentStatus === 'paid') return 'status-badge is-paid';
  if (paymentStatus === 'failed' || paymentStatus === 'cancelled') return 'status-badge is-danger';
  if (paymentStatus === 'unpaid' || paymentStatus === 'pending') return 'status-badge is-warning';
  return 'status-badge is-neutral';
}

function parseDeepLinkedOrderNumber() {
  const hash = String(globalThis.location?.hash || '');
  const match = hash.match(/#(?:orders?|tracking)\/([A-Za-z0-9_-]+)/i);
  return match ? decodeURIComponent(match[1]) : '';
}

function getFilteredCustomerOrders() {
  return state.customerOrders.filter((order) => {
    switch (state.orderFilter) {
      case 'pending_payment':
        return order.status === 'pending_payment';
      case 'paid':
        return order.payment_status === 'paid';
      case 'cod_pending':
        return order.payment_method === 'cod' && order.payment_status === 'unpaid';
      case 'cancelled':
        return order.status === 'cancelled';
      default:
        return true;
    }
  });
}

function renderCustomerOrdersList() {
  const filtered = getFilteredCustomerOrders();
  if (dom.ordersCount) dom.ordersCount.textContent = String(filtered.length);

  if (filtered.length === 0) {
    const empty = el('div', '');
    const p = el('p', 'choice-card-meta', 'No orders match the current filter.');
    const cta = el('a', 'btn btn-secondary', 'Browse Products');
    cta.href = buildPageLink('index.html');
    cta.style.marginTop = '0.75rem';
    empty.append(p, cta);
    dom.ordersList?.replaceChildren(empty);
    return;
  }

  if (!state.selectedOrderNumber || !filtered.some((o) => o.order_number === state.selectedOrderNumber)) {
    state.selectedOrderNumber = filtered[0].order_number;
  }

  const frag = document.createDocumentFragment();
  for (const order of filtered) {
    const isSelected = order.order_number === state.selectedOrderNumber;
    const btn = el('button', isSelected ? 'order-summary-btn is-selected' : 'order-summary-btn');
    btn.type = 'button';
    btn.dataset.orderNumber = order.order_number;

    const top = el('div', 'choice-card-top');
    top.append(
      el('strong', 'mono-ref', order.order_number),
      el('span', statusBadgeClass(order.payment_status), formatPaymentStatusLabel(order.payment_status, order.payment_method, order.is_demo !== false))
    );

    const methodMeta = getPaymentMethodDisplay(order.payment_channel);
    const mid = el('div', 'choice-card-top');
    mid.append(
      el('span', 'choice-card-meta', `${methodMeta.shortName} · ${formatOrderStatusLabel(order.status)}`),
      el('strong', '', formatMinorCurrency(order.total_minor, order.currency))
    );

    const ts = el(
      'span',
      'timeline-time',
      new Date(order.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
    );

    btn.append(top, mid, ts);
    frag.appendChild(btn);
  }
  dom.ordersList?.replaceChildren(frag);
}

function renderSelectedOrderDetail() {
  if (!dom.orderDetail) return;
  const order = state.customerOrders.find((o) => o.order_number === state.selectedOrderNumber);
  if (!order) {
    dom.orderDetail.replaceChildren(
      el('p', 'choice-card-meta', 'Select an order to view items, tracking timeline, payment transactions, and receipt.')
    );
    return;
  }

  const root = el('div', 'orders-stack');
  const payment = (order.payments || [])[0] || {};
  const shipment = (order.shipments || [])[0] || {};
  const channelMeta = getPaymentMethodDisplay(order.payment_channel || payment.payment_channel);

  // Header
  const head = el('div', 'section-card-head');
  const titleWrap = el('div');
  titleWrap.append(
    el('span', 'sim-badge', SIMULATION_NOTICE),
    el('h2', 'section-card-title', `Order ${order.order_number}`)
  );
  titleWrap.querySelector('h2').style.marginTop = '0.4rem';
  const statusWrap = el('div', 'inline-controls');
  statusWrap.append(
    el('span', 'section-step-tag', formatOrderStatusLabel(order.status)),
    el('span', statusBadgeClass(order.payment_status), formatPaymentStatusLabel(order.payment_status, order.payment_method, order.is_demo !== false))
  );
  head.append(titleWrap, statusWrap);
  root.appendChild(head);

  // Action bar for pending online payment or cancellable orders
  const actionsBar = el('div', 'inline-controls');
  if (order.status === 'pending_payment' && order.payment_method === 'online') {
    const country = String(order.shipping_address_snapshot?.country_code || 'BD').toUpperCase();
    const eligible = getEligiblePaymentMethods({
      countryCode: country,
      currency: order.currency,
      supportsCod: false,
    }).filter((m) => m.method === 'online');

    const channelSelect = el('select', 'field-control');
    channelSelect.style.width = 'auto';
    channelSelect.setAttribute('aria-label', 'Choose demo payment provider');
    for (const m of eligible) {
      const opt = el('option', '', m.name);
      opt.value = m.channel;
      if (m.channel === order.payment_channel) opt.selected = true;
      channelSelect.appendChild(opt);
    }

    const payBtn = el('button', 'btn btn-primary', 'Complete / Retry Demo Payment');
    payBtn.type = 'button';
    payBtn.addEventListener('click', () => handleRetryOrderPayment(order, channelSelect.value));
    actionsBar.append(channelSelect, payBtn);
  }

  if (order.status === 'pending_payment' || order.status === 'confirmed') {
    const cancelBtn = el('button', 'btn btn-secondary', 'Cancel Order & Restore Stock');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => handleCancelOrder(order));
    actionsBar.appendChild(cancelBtn);
  }
  if (actionsBar.childElementCount > 0) {
    root.appendChild(actionsBar);
  }

  // Simulated Receipt Card
  const receiptSection = el('div');
  receiptSection.appendChild(el('h3', 'checkout-subheading', 'Simulated Payment & Order Receipt'));
  const receiptHolder = el('div');
  renderSimulatedReceiptCard(receiptHolder, {
    transaction_ref: payment.provider_reference || `DEMO-${order.payment_channel?.toUpperCase() || 'ORDER'}`,
    order_number: order.order_number,
    payment_channel: order.payment_channel || payment.payment_channel,
    amount_minor: order.total_minor,
    currency: order.currency,
    payment_status: order.payment_status,
    order_status: order.status,
    paid_at: payment.paid_at,
    created_at: order.created_at,
  });
  receiptSection.appendChild(receiptHolder);
  root.appendChild(receiptSection);

  // Items Snapshot
  const itemsWrap = el('div');
  itemsWrap.appendChild(el('h3', 'checkout-subheading', `Items Snapshot (${(order.order_items || []).length})`));
  const itemsUl = el('ul', 'summary-items-list');
  for (const item of order.order_items || []) {
    const li = el('li', 'summary-item');
    const left = el('div');
    left.append(
      el('span', 'summary-item-title', item.product_title_snapshot),
      el('span', 'summary-item-sub', `SKU ${item.sku_snapshot} · Qty ${item.quantity} × ${formatMinorCurrency(item.unit_price_minor, item.currency)}`)
    );
    li.append(left, el('strong', '', formatMinorCurrency(item.line_total_minor, item.currency)));
    itemsUl.appendChild(li);
  }
  itemsWrap.appendChild(itemsUl);
  root.appendChild(itemsWrap);

  // Shipping & Courier Tracking
  const shipBox = el('div', 'order-receipt-card');
  const addr = order.shipping_address_snapshot || {};
  shipBox.append(
    el('p', 'choice-card-meta', `Destination: ${addr.recipient_name || ''} · ${addr.line1 || ''}, ${addr.city || ''} ${addr.postal_code || ''} (${addr.country_code || ''})`),
    el('p', 'choice-card-meta', `Shipment Status: ${String(shipment.status || 'pending').replace(/_/g, ' ')}${shipment.courier_name ? ` · Courier: ${shipment.courier_name}` : ''}${shipment.tracking_number ? ` · Tracking: ${shipment.tracking_number}` : ''}`),
    el('p', 'choice-card-meta', `Payment Method: ${channelMeta.name} (${order.currency})`)
  );
  root.appendChild(shipBox);

  // Append-Only Payment Transaction Ledger
  const ledgerWrap = el('div');
  ledgerWrap.appendChild(el('h3', 'checkout-subheading', 'Append-Only Demo Payment Ledger'));
  const txs = order.payment_transactions || [];
  if (txs.length === 0) {
    ledgerWrap.appendChild(el('p', 'choice-card-meta', 'No online demo payment attempts initiated yet.'));
  } else {
    const txList = el('ul', 'timeline-list');
    for (const tx of txs) {
      const li = el('li', 'timeline-item');
      li.append(
        el('div', '', `${tx.event_type.toUpperCase()} · ${formatMinorCurrency(tx.amount_minor, tx.currency)} (${tx.status})`),
        el('div', 'mono-ref', tx.transaction_ref),
        el('div', 'choice-card-meta', tx.simulation_notice || SIMULATION_NOTICE),
        el('span', 'timeline-time', new Date(tx.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }))
      );
      txList.appendChild(li);
    }
    ledgerWrap.appendChild(txList);
  }
  root.appendChild(ledgerWrap);

  // Order & Tracking Timeline
  const timelineWrap = el('div');
  timelineWrap.appendChild(el('h3', 'checkout-subheading', 'Order & Tracking Timeline'));
  const historyList = el('ul', 'timeline-list');
  for (const h of order.order_status_history || []) {
    const li = el('li', 'timeline-item');
    li.append(
      el('strong', '', formatOrderStatusLabel(h.to_status)),
      el('div', 'choice-card-meta', h.note || ''),
      el('span', 'timeline-time', new Date(h.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }))
    );
    historyList.appendChild(li);
  }
  timelineWrap.appendChild(historyList);
  root.appendChild(timelineWrap);

  dom.orderDetail.replaceChildren(root);
}

async function handleRetryOrderPayment(order, selectedChannel) {
  if (state.isBusy) return;
  setError('');
  state.isBusy = true;
  try {
    const txSession = await initiateDemoPayment({
      client: state.runtime.client,
      orderId: order.id,
      paymentChannel: selectedChannel || order.payment_channel,
    });
    demoPaymentModal.open({
      client: state.runtime.client,
      session: {
        orderId: txSession.order_id,
        orderNumber: txSession.order_number,
        transactionRef: txSession.transaction_ref,
        paymentChannel: txSession.payment_channel,
        currency: txSession.currency,
        amountMinor: txSession.amount_minor,
        completeKey: generateIdempotencyKey('retry'),
      },
      onCompleted: async () => {
        await reloadOrders();
        showToast(dom.toastRegion, 'Demo payment ledger updated.');
      },
    });
  } catch (err) {
    setError(err?.message || 'Unable to initiate demo payment attempt.');
  } finally {
    state.isBusy = false;
  }
}

async function handleCancelOrder(order) {
  if (state.isBusy) return;
  setError('');
  state.isBusy = true;
  try {
    await cancelCustomerOrder({
      client: state.runtime.client,
      orderId: order.id,
      reason: 'Cancelled by customer from Orders page.',
    });
    await reloadOrders();
    showToast(dom.toastRegion, `Order ${order.order_number} cancelled and stock restored.`);
  } catch (err) {
    setError(err?.message || 'Unable to cancel order.');
  } finally {
    state.isBusy = false;
  }
}

function getFilteredAdminOrders() {
  return state.adminOrders.filter((order) => {
    if (state.adminFilter === 'cod_uncollected') {
      return order.payment_method === 'cod' && order.payment_status === 'unpaid' && order.status !== 'cancelled';
    }
    if (state.adminFilter === 'cod_all') {
      return order.payment_method === 'cod';
    }
    return true;
  });
}

function getNextAdminStatuses(currentStatus) {
  const transitions = {
    confirmed: ['processing', 'packed'],
    processing: ['packed', 'shipped'],
    packed: ['shipped'],
    shipped: ['out_for_delivery', 'delivered'],
    out_for_delivery: ['delivered'],
  };
  return transitions[currentStatus] || [];
}

function renderAdminOrdersPanel() {
  if (!dom.adminOrdersList || state.session?.profile?.role !== 'admin') return;

  const orders = getFilteredAdminOrders();
  if (orders.length === 0) {
    dom.adminOrdersList.replaceChildren(
      el('div', 'panel-card', 'No orders match this Admin COD filter.')
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const order of orders) {
    const card = el('div', 'admin-order-row');
    const payment = (order.payments || [])[0] || {};
    const cust = order.profiles || {};

    const top = el('div', 'choice-card-top');
    top.append(
      el('strong', 'mono-ref', `${order.order_number} · ${formatMinorCurrency(order.total_minor, order.currency)}`),
      el('span', statusBadgeClass(order.payment_status), formatPaymentStatusLabel(order.payment_status, order.payment_method, true))
    );

    const meta = el(
      'p',
      'choice-card-meta',
      `Customer: ${cust.full_name || 'Customer'} (${cust.email || order.user_id}) · Method: ${getPaymentMethodDisplay(order.payment_channel).name} · Order Status: ${formatOrderStatusLabel(order.status)}`
    );
    meta.style.margin = '0';

    const refLine = el(
      'p',
      'choice-card-meta',
      `Reference: ${payment.provider_reference || 'DEMO-PENDING'} · ${SIMULATION_NOTICE}`
    );
    refLine.style.margin = '0';

    card.append(top, meta, refLine);

    const controls = el('div', 'inline-controls');

    // Step progression controls for pre-delivered orders
    const nextSteps = getNextAdminStatuses(order.status);
    if (order.payment_method === 'cod' && nextSteps.length > 0) {
      const sel = el('select', 'field-control');
      sel.style.width = 'auto';
      sel.style.maxWidth = '100%';
      sel.setAttribute('aria-label', `Next delivery status for order ${order.order_number}`);
      for (const s of nextSteps) {
        const opt = el('option', '', `Advance -> ${formatOrderStatusLabel(s)}`);
        opt.value = s;
        sel.appendChild(opt);
      }
      const advanceBtn = el('button', 'btn btn-secondary', 'Update Delivery Status');
      advanceBtn.type = 'button';
      advanceBtn.addEventListener('click', async () => {
        setError('');
        advanceBtn.disabled = true;
        try {
          await adminAdvanceOrderStatus({
            client: state.runtime.client,
            orderId: order.id,
            nextStatus: sel.value,
            note: 'Admin updated simulated delivery stage.',
          });
          await reloadOrders();
          showToast(dom.toastRegion, `Order ${order.order_number} moved to ${sel.value}.`);
        } catch (err) {
          setError(err?.message || 'Unable to update order status.');
        } finally {
          advanceBtn.disabled = false;
        }
      });
      controls.append(sel, advanceBtn);
    }

    // COD Collection simulation when delivered & unpaid
    if (order.payment_method === 'cod' && order.status === 'delivered' && order.payment_status === 'unpaid') {
      const noteInput = el('input', 'field-control');
      noteInput.type = 'text';
      noteInput.placeholder = 'Optional collector note (e.g. Demo courier settled)';
      noteInput.setAttribute('aria-label', `COD collector reference note for order ${order.order_number}`);
      noteInput.maxLength = 300;
      noteInput.style.flex = '1 1 220px';

      const collectBtn = el('button', 'btn btn-primary', 'Simulate COD Collected (Demo)');
      collectBtn.type = 'button';
      collectBtn.addEventListener('click', async () => {
        setError('');
        collectBtn.disabled = true;
        try {
          const res = await adminSimulateCodCollection({
            client: state.runtime.client,
            orderId: order.id,
            note: noteInput.value,
          });
          await reloadOrders();
          showToast(
            dom.toastRegion,
            `Simulated COD collected (${res.transaction_ref}) — No real money transferred.`
          );
        } catch (err) {
          setError(err?.message || 'Unable to mark simulated COD as collected.');
        } finally {
          collectBtn.disabled = false;
        }
      });
      controls.append(noteInput, collectBtn);
    }

    if (controls.childElementCount > 0) {
      card.appendChild(controls);
    }

    // Show COD collection history entries for admin audit transparency
    const txs = order.payment_transactions || [];
    if (txs.length > 0) {
      const txSummary = el(
        'p',
        'choice-card-meta',
        `Ledger events (${txs.length}): ${txs.map((t) => `${t.event_type} [${t.transaction_ref}]`).join(' -> ')}`
      );
      txSummary.style.margin = '0';
      card.appendChild(txSummary);
    }

    frag.appendChild(card);
  }
  dom.adminOrdersList.replaceChildren(frag);
}

async function reloadOrders() {
  if (!state.runtime?.client || !state.session?.user) return;
  setError('');
  try {
    state.customerOrders = await fetchCustomerOrdersWithDetails({
      client: state.runtime.client,
      userId: state.session.user.id,
    });
    const isCompatMode = state.customerOrders.some((o) => o._migration012Pending);
    if (isCompatMode) {
      setError(
        'Compatibility Mode: Loaded existing Migration 001–011 orders cleanly. Simulated multi-payment ledger & channels require applying Migration 012.'
      );
    }
    renderCustomerOrdersList();
    renderSelectedOrderDetail();

    if (state.session.profile?.role === 'admin') {
      state.adminOrders = await adminFetchOrdersForManagement({
        client: state.runtime.client,
      });
      renderAdminOrdersPanel();
    }
  } catch (err) {
    setError(err?.message || 'Unable to load orders.');
  }
}

function switchWorkspaceTab(tabKey) {
  const target = tabKey === 'admin' && state.session?.profile?.role === 'admin' ? 'admin' : 'customer';
  state.activeTab = target;
  dom.tabCustomerBtn?.classList.toggle('is-active', target === 'customer');
  dom.tabCustomerBtn?.setAttribute('aria-selected', String(target === 'customer'));
  dom.tabAdminBtn?.classList.toggle('is-active', target === 'admin');
  dom.tabAdminBtn?.setAttribute('aria-selected', String(target === 'admin'));
  if (dom.panelCustomer) dom.panelCustomer.hidden = target !== 'customer';
  if (dom.panelAdmin) dom.panelAdmin.hidden = target !== 'admin';
}

function bindEvents() {
  dom.tabCustomerBtn?.addEventListener('click', () => switchWorkspaceTab('customer'));
  dom.tabAdminBtn?.addEventListener('click', () => switchWorkspaceTab('admin'));

  dom.filterChips?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-order-filter]');
    if (!chip) return;
    state.orderFilter = chip.dataset.orderFilter;
    for (const btn of dom.filterChips.querySelectorAll('.filter-chip')) {
      const active = btn === chip;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    renderCustomerOrdersList();
    renderSelectedOrderDetail();
  });

  dom.adminFilters?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-admin-filter]');
    if (!chip) return;
    state.adminFilter = chip.dataset.adminFilter;
    for (const btn of dom.adminFilters.querySelectorAll('.filter-chip')) {
      const active = btn === chip;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    renderAdminOrdersPanel();
  });

  dom.ordersList?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-order-number]');
    if (!btn) return;
    state.selectedOrderNumber = btn.dataset.orderNumber;
    renderCustomerOrdersList();
    renderSelectedOrderDetail();
  });

  dom.refreshBtn?.addEventListener('click', reloadOrders);

  dom.signoutBtn?.addEventListener('click', async () => {
    await signOutSession();
    globalThis.location.href = buildPageLink('index.html');
  });

  globalThis.addEventListener?.('hashchange', () => {
    const num = parseDeepLinkedOrderNumber();
    if (num && state.customerOrders.some((o) => o.order_number === num)) {
      state.selectedOrderNumber = num;
      renderCustomerOrdersList();
      renderSelectedOrderDetail();
    }
  });
}

async function initOrdersPage() {
  dom = queryDom();
  demoPaymentModal = createDemoPaymentModalController();
  bindEvents();

  if (dom.brandLink) dom.brandLink.href = buildPageLink('index.html');
  if (dom.storeLink) dom.storeLink.href = buildPageLink('index.html');
  if (dom.checkoutLink) dom.checkoutLink.href = buildPageLink('checkout.html');
  if (dom.accountLink) dom.accountLink.href = buildPageLink('account.html');
  if (dom.adminLink) dom.adminLink.href = buildPageLink('admin.html');
  if (dom.fullAdminLink) dom.fullAdminLink.href = buildPageLink('admin.html');

  state.selectedOrderNumber = parseDeepLinkedOrderNumber();
  state.runtime = await getSupabaseRuntime();

  if (!state.runtime.configured || !state.runtime.client) {
    const isLocal = ['127.0.0.1', 'localhost'].includes(String(globalThis.location?.hostname || '').toLowerCase());
    showStatusCard(
      'Supabase Connection Required',
      'Order history, simulated receipts, and payment ledgers require connecting your Supabase project (?local_config=1).',
      isLocal ? './orders.html?local_config=1' : buildPageLink('index.html'),
      isLocal ? 'Connect Local Supabase (?local_config=1)' : 'Back to Storefront'
    );
    return;
  }

  let sessionPromiseResolve;
  const firstSessionReady = new Promise((res) => {
    sessionPromiseResolve = res;
  });

  subscribeSession((snap) => {
    state.session = snap;
    if (snap?.initialized) {
      sessionPromiseResolve(snap);
    }
  });

  const snap = await initSessionManager({ runtimeOverride: state.runtime });
  await firstSessionReady;

  if (snap.status !== 'authenticated' || !snap.user) {
    const authHref = `${buildPageLink('auth.html', `next=${encodeURIComponent(buildPageLink('orders.html'))}`)}#login`;
    if (dom.signinLink) {
      dom.signinLink.hidden = false;
      dom.signinLink.href = authHref;
    }
    showStatusCard(
      'Sign In to View Your Orders & Receipts',
      'Orders, payment transaction history, and DEMO receipts are scoped strictly to your authenticated customer account.',
      authHref,
      'Sign In to Continue'
    );
    return;
  }

  if (dom.signoutBtn) dom.signoutBtn.hidden = false;
  const isAdmin = snap.profile?.role === 'admin' && snap.profile?.is_active !== false;
  if (dom.adminLink) dom.adminLink.hidden = !isAdmin;
  if (dom.roleBadge) {
    dom.roleBadge.hidden = false;
    dom.roleBadge.textContent = isAdmin ? 'Admin · Demo COD Enabled' : 'Customer Account';
  }
  if (dom.tabAdminBtn) {
    dom.tabAdminBtn.hidden = !isAdmin;
  }

  dom.statusBox.hidden = true;
  dom.workspace.hidden = false;
  await reloadOrders();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initOrdersPage, { once: true });
  } else {
    initOrdersPage();
  }
}
