import {
  ADMIN_ORDER_TRANSITIONS,
  adminAdjustProductStock,
  adminAssignShipment,
  adminFetchCatalogOverview,
  adminFetchCustomers,
  adminFetchStoreSettings,
  adminRecordOrderRefund,
  adminSetProductActive,
  adminUpdateDemoPaymentSettings,
  adminUploadProductImage,
  adminUpsertCategory,
  adminUpsertProduct,
  assertAdminSession,
  computeAdminDashboardMetrics,
  filterAdminOrders,
  formatAdminShippingRateSummary,
  getAllowedNextOrderStatuses,
  SHIPMENT_STATUS_OPTIONS,
} from './services/admin-service.js';
import {
  adminAdvanceOrderStatus,
  adminFetchOrdersForManagement,
  adminSimulateCodCollection,
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  getPaymentMethodDisplay,
} from './services/demo-payment-service.js';
import {
  initSessionManager,
  signOutSession,
  subscribeSession,
} from './services/session-manager.js';
import { getSupabaseRuntime } from './services/supabase-client.js';
import { showToast } from './ui/dom.js';
import { buildStorePageHref, formatMinorCurrency } from './utils.js';

const state = {
  runtime: null,
  session: null,
  activeTab: 'overview',
  orders: [],
  products: [],
  categories: [],
  customers: [],
  settingsData: null,
  selectedOrderId: '',
  orderSearch: '',
  orderStatusFilter: 'all',
  orderChannelFilter: 'all',
  productSearch: '',
  productFilter: 'all',
  customerSearch: '',
};

let dom = {};

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

function buildPageLink(pageFile, queryParams = '') {
  return buildStorePageHref(pageFile, queryParams);
}

function isLocalHostname() {
  const h = String(globalThis.location?.hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost';
}

function queryDom() {
  return {
    brandLink: document.getElementById('admin-brand-link'),
    storeLink: document.getElementById('admin-store-link'),
    accountLink: document.getElementById('admin-account-link'),
    ordersLink: document.getElementById('admin-orders-link'),
    signinLink: document.getElementById('admin-signin-link'),
    signoutBtn: document.getElementById('admin-signout-btn'),
    identityBadge: document.getElementById('admin-identity-badge'),
    refreshAllBtn: document.getElementById('admin-refresh-all-btn'),
    statusBox: document.getElementById('admin-status-box'),
    feedback: document.getElementById('admin-feedback'),
    workspace: document.getElementById('admin-workspace'),
    tabsWrap: document.getElementById('admin-tabs'),
    tabOrdersCount: document.getElementById('admin-tab-orders-count'),
    tabProductsCount: document.getElementById('admin-tab-products-count'),
    tabCustomersCount: document.getElementById('admin-tab-customers-count'),
    panels: {
      overview: document.getElementById('panel-admin-overview'),
      orders: document.getElementById('panel-admin-orders'),
      products: document.getElementById('panel-admin-products'),
      customers: document.getElementById('panel-admin-customers'),
      settings: document.getElementById('panel-admin-settings'),
    },
    kpiGrid: document.getElementById('admin-kpi-grid'),
    actionQueue: document.getElementById('admin-action-queue'),
    lowStockList: document.getElementById('admin-low-stock-list'),
    orderSearch: document.getElementById('admin-order-search'),
    orderStatusFilter: document.getElementById('admin-order-status-filter'),
    orderChannelFilter: document.getElementById('admin-order-channel-filter'),
    filteredOrdersCount: document.getElementById('admin-filtered-orders-count'),
    ordersList: document.getElementById('admin-orders-list'),
    orderDetail: document.getElementById('admin-order-detail'),
    newProductBtn: document.getElementById('admin-new-product-btn'),
    productSearch: document.getElementById('admin-product-search'),
    productFilter: document.getElementById('admin-product-filter'),
    productForm: document.getElementById('admin-product-form'),
    prodId: document.getElementById('prod-id'),
    prodFormHeading: document.getElementById('prod-form-heading'),
    prodTitle: document.getElementById('prod-title'),
    prodSku: document.getElementById('prod-sku'),
    prodSlug: document.getElementById('prod-slug'),
    prodCategory: document.getElementById('prod-category'),
    prodPricePoisha: document.getElementById('prod-price-poisha'),
    prodPricePreview: document.getElementById('prod-price-preview'),
    prodComparePoisha: document.getElementById('prod-compare-poisha'),
    prodUsdCents: document.getElementById('prod-usd-cents'),
    prodWeight: document.getElementById('prod-weight'),
    prodStock: document.getElementById('prod-stock'),
    prodLowStock: document.getElementById('prod-low-stock'),
    prodShippingClass: document.getElementById('prod-shipping-class'),
    prodImageUrl: document.getElementById('prod-image-url'),
    prodImageFile: document.getElementById('prod-image-file'),
    prodDescription: document.getElementById('prod-description'),
    prodActive: document.getElementById('prod-active'),
    prodOversized: document.getElementById('prod-oversized'),
    prodSaveBtn: document.getElementById('prod-save-btn'),
    prodCancelBtn: document.getElementById('prod-cancel-btn'),
    productsList: document.getElementById('admin-products-list'),
    catForm: document.getElementById('admin-category-form'),
    catId: document.getElementById('cat-id'),
    catName: document.getElementById('cat-name'),
    catSlug: document.getElementById('cat-slug'),
    catOrder: document.getElementById('cat-order'),
    catActive: document.getElementById('cat-active'),
    catSaveBtn: document.getElementById('cat-save-btn'),
    categoriesList: document.getElementById('admin-categories-list'),
    customerSearch: document.getElementById('admin-customer-search'),
    customersList: document.getElementById('admin-customers-list'),
    settingsForm: document.getElementById('admin-settings-form'),
    settingCodEnabled: document.getElementById('setting-cod-enabled'),
    settingDemoPaymentsEnabled: document.getElementById('setting-demo-payments-enabled'),
    settingRealDisabled: document.getElementById('setting-real-online-disabled'),
    settingRealNote: document.getElementById('setting-real-status-note'),
    settingsSaveBtn: document.getElementById('settings-save-btn'),
    rulesSummary: document.getElementById('admin-rules-summary'),
    toastRegion: document.getElementById('toast-region'),
  };
}

function setBanner(message, variant = 'error') {
  if (!dom.feedback) return;
  dom.feedback.className = variant === 'success' ? 'auth-banner is-success' : 'auth-banner is-error';
  dom.feedback.textContent = message || '';
  dom.feedback.hidden = !message;
}

function showStatusCard(title, message, href, label, secondary = null) {
  if (!dom.statusBox) return;
  const h = el('h2', 'section-card-title', title);
  const p = el('p', 'page-subtitle', message);
  p.style.margin = '0.5rem 0 1rem';
  const controls = el('div', 'inline-controls');
  const a = el('a', 'btn btn-primary', label);
  a.href = href;
  controls.appendChild(a);
  if (secondary?.href && secondary?.label) {
    const s = el('a', 'btn btn-secondary', secondary.label);
    s.href = secondary.href;
    controls.appendChild(s);
  }
  dom.statusBox.replaceChildren(h, p, controls);
  dom.statusBox.hidden = false;
}

function switchTab(tabKey) {
  const valid = ['overview', 'orders', 'products', 'customers', 'settings'].includes(tabKey)
    ? tabKey
    : 'overview';
  state.activeTab = valid;
  for (const [key, panel] of Object.entries(dom.panels)) {
    if (panel) panel.hidden = key !== valid;
  }
  for (const btn of dom.tabsWrap?.querySelectorAll('[data-admin-tab]') || []) {
    const active = btn.dataset.adminTab === valid;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
}

function statusBadgeClass(paymentStatus) {
  if (paymentStatus === 'paid') return 'status-badge is-paid';
  if (paymentStatus === 'failed' || paymentStatus === 'cancelled' || paymentStatus === 'refunded') {
    return 'status-badge is-danger';
  }
  if (paymentStatus === 'unpaid' || paymentStatus === 'pending') return 'status-badge is-warning';
  return 'status-badge is-neutral';
}

function renderOverview() {
  const metrics = computeAdminDashboardMetrics({
    orders: state.orders,
    products: state.products,
  });

  if (dom.tabOrdersCount) dom.tabOrdersCount.textContent = String(metrics.totalOrders);
  if (dom.tabProductsCount) dom.tabProductsCount.textContent = String(metrics.totalProducts);
  if (dom.tabCustomersCount) dom.tabCustomersCount.textContent = String(state.customers.length);

  if (dom.kpiGrid) {
    const cards = [
      { label: 'Total Orders', value: String(metrics.totalOrders), note: 'All demo store orders' },
      { label: 'Pending Orders', value: String(metrics.pendingOrders), note: 'Awaiting simulated payment' },
      { label: 'Confirmed Orders', value: String(metrics.confirmedOrders), note: 'Ready for processing' },
      { label: 'Processing Orders', value: String(metrics.processingOrders), note: 'Processing & Packed' },
      { label: 'Shipped Orders', value: String(metrics.shippedOrders), note: 'In transit / Out for delivery' },
      { label: 'Delivered Orders', value: String(metrics.deliveredOrders), note: 'Completed delivery' },
      { label: 'Cancelled / Returned', value: String(metrics.cancelledOrders), note: 'Cancelled, Returned & Refunded' },
      { label: 'Uncollected Demo COD', value: String(metrics.uncollectedCodOrders), note: 'Pending collection' },
      {
        label: 'Simulated Paid (BDT)',
        value: formatMinorCurrency(metrics.collectedDemoValueMinor.BDT, 'BDT'),
        note: 'Demo Simulation Value — No Real Money',
      },
      {
        label: 'Simulated Paid (USD)',
        value: formatMinorCurrency(metrics.collectedDemoValueMinor.USD, 'USD'),
        note: 'Demo Simulation Value — No Real Money',
      },
      {
        label: 'Low Stock Products',
        value: String(metrics.lowStockProducts),
        note: `Active catalog: ${metrics.activeProducts} / ${metrics.totalProducts}`,
      },
      {
        label: 'Out of Stock Products',
        value: String(metrics.outOfStockProducts),
        note: 'Requires stock adjustment',
      },
    ];

    const frag = document.createDocumentFragment();
    for (const c of cards) {
      const card = el('div', 'kpi-card');
      card.append(
        el('span', 'kpi-label', c.label),
        el('strong', 'kpi-value', c.value),
        el('span', 'choice-card-meta', c.note)
      );
      frag.appendChild(card);
    }
    dom.kpiGrid.replaceChildren(frag);
  }

  if (dom.actionQueue) {
    const needsAction = state.orders
      .filter(
        (o) =>
          (o.payment_method === 'cod' && o.payment_status === 'unpaid' && o.status !== 'cancelled') ||
          ['confirmed', 'processing', 'packed'].includes(o.status)
      )
      .slice(0, 6);

    if (needsAction.length === 0) {
      dom.actionQueue.replaceChildren(el('p', 'choice-card-meta', 'No pending COD collections or fulfillment actions right now.'));
    } else {
      const frag = document.createDocumentFragment();
      for (const order of needsAction) {
        const row = el('button', 'order-summary-btn');
        row.type = 'button';
        const top = el('div', 'choice-card-top');
        top.append(
          el('strong', 'mono-ref', order.order_number),
          el('span', statusBadgeClass(order.payment_status), formatPaymentStatusLabel(order.payment_status, order.payment_method, true))
        );
        const sub = el('div', 'choice-card-top');
        sub.append(
          el('span', 'choice-card-meta', `${order.profiles?.full_name || order.shipping_address_snapshot?.recipient_name || 'Customer'} · ${formatOrderStatusLabel(order.status)}`),
          el('strong', '', formatMinorCurrency(order.total_minor, order.currency))
        );
        row.append(top, sub);
        row.addEventListener('click', () => {
          state.selectedOrderId = order.id;
          switchTab('orders');
          renderOrdersTab();
        });
        frag.appendChild(row);
      }
      dom.actionQueue.replaceChildren(frag);
    }
  }

  if (dom.lowStockList) {
    const lowItems = state.products
      .filter((p) => p.stock_qty <= (p.low_stock_threshold ?? 5))
      .slice(0, 8);
    if (lowItems.length === 0) {
      dom.lowStockList.replaceChildren(el('p', 'choice-card-meta', 'All catalog products are well above low-stock thresholds.'));
    } else {
      const frag = document.createDocumentFragment();
      for (const prod of lowItems) {
        const card = el('div', 'choice-card');
        card.style.flexDirection = 'column';
        const top = el('div', 'choice-card-top');
        top.append(
          el('strong', 'choice-card-title', prod.title),
          el('span', prod.stock_qty <= 0 ? 'status-badge is-danger' : 'status-badge is-warning', `Stock: ${prod.stock_qty}`)
        );
        card.append(
          top,
          el('span', 'choice-card-meta', `SKU: ${prod.sku} · Threshold: ${prod.low_stock_threshold ?? 5}`)
        );
        frag.appendChild(card);
      }
      dom.lowStockList.replaceChildren(frag);
    }
  }
}

function renderOrdersTab() {
  const filtered = filterAdminOrders(state.orders, {
    query: state.orderSearch,
    status: state.orderStatusFilter,
    channel: state.orderChannelFilter,
  });

  if (dom.filteredOrdersCount) dom.filteredOrdersCount.textContent = String(filtered.length);

  if (dom.ordersList) {
    if (filtered.length === 0) {
      dom.ordersList.replaceChildren(el('p', 'choice-card-meta', 'No orders match your current search or filters.'));
    } else {
      if (!state.selectedOrderId || !filtered.some((o) => o.id === state.selectedOrderId)) {
        state.selectedOrderId = filtered[0].id;
      }

      const frag = document.createDocumentFragment();
      for (const order of filtered) {
        const isSelected = order.id === state.selectedOrderId;
        const btn = el('button', isSelected ? 'order-summary-btn is-selected' : 'order-summary-btn');
        btn.type = 'button';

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

        const cust = el(
          'span',
          'timeline-time',
          `${order.profiles?.full_name || order.shipping_address_snapshot?.recipient_name || 'Customer'} (${order.profiles?.email || 'No email'})`
        );

        btn.append(top, mid, cust);
        btn.addEventListener('click', () => {
          state.selectedOrderId = order.id;
          renderOrdersTab();
        });
        frag.appendChild(btn);
      }
      dom.ordersList.replaceChildren(frag);
    }
  }

  renderAdminOrderDetail(filtered.find((o) => o.id === state.selectedOrderId) || null);
}

function renderAdminOrderDetail(order) {
  if (!dom.orderDetail) return;
  if (!order) {
    dom.orderDetail.replaceChildren(
      el('p', 'choice-card-meta', 'Select an order to inspect items, customer address, fulfillment status, tracking, and COD actions.')
    );
    return;
  }

  const root = el('div', 'orders-stack');
  const methodMeta = getPaymentMethodDisplay(order.payment_channel);
  const shipment = (order.shipments || [])[0] || {};
  const payment = (order.payments || [])[0] || {};

  const head = el('div', 'section-card-head');
  const titleWrap = el('div', '');
  titleWrap.append(
    el('h2', 'section-card-title', `Order ${order.order_number}`),
    el('p', 'choice-card-meta', `Created ${new Date(order.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })} · Simulation Mode`)
  );
  const badges = el('div', 'inline-controls');
  badges.append(
    el('span', 'section-step-tag', `Order: ${formatOrderStatusLabel(order.status)}`),
    el('span', statusBadgeClass(order.payment_status), `Payment: ${formatPaymentStatusLabel(order.payment_status, order.payment_method, order.is_demo !== false)}`)
  );
  head.append(titleWrap, badges);
  root.appendChild(head);

  // Customer & Shipping Destination
  const addr = order.shipping_address_snapshot || {};
  const destCard = el('div', 'choice-card');
  destCard.style.flexDirection = 'column';
  destCard.append(
    el('strong', 'choice-card-title', `Customer & Shipping Destination (${methodMeta.name})`),
    el('span', 'choice-card-meta', `Account: ${order.profiles?.full_name || '--'} (${order.profiles?.email || '--'})`),
    el('span', 'choice-card-meta', `Recipient: ${addr.recipient_name || '--'} · Phone: ${addr.phone || '--'}`),
    el('span', 'choice-card-meta', `${addr.line1 || ''}${addr.area ? `, ${addr.area}` : ''}, ${addr.city || ''} ${addr.postal_code || ''}, ${addr.country_code || ''}`),
    el('strong', '', `Total: ${formatMinorCurrency(order.total_minor, order.currency)} (Subtotal ${formatMinorCurrency(order.subtotal_minor, order.currency)} · Tax ${formatMinorCurrency(order.tax_minor, order.currency)} · Shipping ${formatMinorCurrency(order.shipping_minor, order.currency)})`)
  );
  root.appendChild(destCard);

  // Items
  const itemsWrap = el('div', '');
  itemsWrap.appendChild(el('h3', 'checkout-subheading', 'Order Line Items'));
  const ul = el('ul', 'summary-items-list');
  for (const item of order.order_items || []) {
    const li = el('li', 'summary-item');
    const left = el('div', '');
    left.append(
      el('span', 'summary-item-title', item.product_title_snapshot),
      el('span', 'summary-item-sub', `SKU ${item.sku_snapshot} · Qty ${item.quantity} × ${formatMinorCurrency(item.unit_price_minor, item.currency)}`)
    );
    li.append(left, el('strong', '', formatMinorCurrency(item.line_total_minor, item.currency)));
    ul.appendChild(li);
  }
  itemsWrap.appendChild(ul);
  root.appendChild(itemsWrap);

  // 1. Order Status Transition Control
  const nextStatuses = getAllowedNextOrderStatuses(order.status);
  if (nextStatuses.length > 0) {
    const statusForm = el('form', 'admin-subcard orders-stack');
    statusForm.appendChild(el('strong', 'choice-card-title', 'Update Order Status'));
    const row = el('div', 'inline-controls');
    const sel = el('select', 'field-control');
    sel.style.width = 'auto';
    sel.style.maxWidth = '100%';
    sel.setAttribute('aria-label', `Next status for order ${order.order_number}`);
    for (const s of nextStatuses) {
      const opt = el('option', '', formatOrderStatusLabel(s));
      opt.value = s;
      sel.appendChild(opt);
    }
    const noteInput = el('input', 'field-control');
    noteInput.type = 'text';
    noteInput.placeholder = 'Status transition note (optional)';
    noteInput.setAttribute('aria-label', `Status transition note for order ${order.order_number}`);
    noteInput.style.flex = '1 1 180px';
    const saveBtn = el('button', 'btn btn-secondary', 'Apply Status');
    saveBtn.type = 'submit';
    row.append(sel, noteInput, saveBtn);
    statusForm.appendChild(row);
    statusForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setBanner('');
      saveBtn.disabled = true;
      try {
        await adminAdvanceOrderStatus({
          client: state.runtime.client,
          orderId: order.id,
          nextStatus: sel.value,
          note: noteInput.value,
        });
        await reloadAllAdminData();
        showToast(dom.toastRegion, `Order ${order.order_number} moved to ${sel.value}.`);
      } catch (err) {
        setBanner(err?.message || 'Unable to update order status.');
      } finally {
        saveBtn.disabled = false;
      }
    });
    root.appendChild(statusForm);
  }

  // 2. Demo COD Collection Control (only delivered + unpaid COD)
  if (order.payment_method === 'cod' && order.status === 'delivered' && order.payment_status === 'unpaid') {
    const codForm = el('form', 'admin-subcard orders-stack');
    codForm.appendChild(el('strong', 'choice-card-title', 'Demo Cash on Delivery Collection'));
    const row = el('div', 'inline-controls');
    const noteInput = el('input', 'field-control');
    noteInput.type = 'text';
    noteInput.placeholder = 'Collector reference / courier note';
    noteInput.setAttribute('aria-label', `COD collector reference for order ${order.order_number}`);
    noteInput.style.flex = '1 1 200px';
    const collectBtn = el('button', 'btn btn-primary', 'Mark COD Collected (Demo)');
    collectBtn.type = 'submit';
    row.append(noteInput, collectBtn);
    codForm.appendChild(row);
    codForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setBanner('');
      collectBtn.disabled = true;
      try {
        const res = await adminSimulateCodCollection({
          client: state.runtime.client,
          orderId: order.id,
          note: noteInput.value,
        });
        await reloadAllAdminData();
        showToast(dom.toastRegion, `COD marked collected (${res.transaction_ref}) — No real money transferred.`);
      } catch (err) {
        setBanner(err?.message || 'Unable to collect demo COD.');
      } finally {
        collectBtn.disabled = false;
      }
    });
    root.appendChild(codForm);
  }

  // 3. Courier / Shipment Tracking Assignment
  const shipForm = el('form', 'admin-subcard address-form-grid');
  const shipHead = el('div', 'field-group is-full');
  shipHead.appendChild(el('strong', 'choice-card-title', 'Courier & Tracking Details'));
  shipForm.appendChild(shipHead);

  const courierGrp = el('div', 'field-group');
  courierGrp.append(el('label', '', 'Courier Name'));
  const courierInput = el('input', 'field-control');
  courierInput.required = true;
  courierInput.setAttribute('aria-label', 'Courier Name');
  courierInput.value = shipment.courier_name || '';
  courierInput.placeholder = 'Pathao / Steadfast / DHL Express';
  courierGrp.appendChild(courierInput);

  const trackGrp = el('div', 'field-group');
  trackGrp.append(el('label', '', 'Tracking Number'));
  const trackInput = el('input', 'field-control');
  trackInput.required = true;
  trackInput.setAttribute('aria-label', 'Tracking Number');
  trackInput.value = shipment.tracking_number || '';
  trackInput.placeholder = 'AB-TRK-1001';
  trackGrp.appendChild(trackInput);

  const shipStatusGrp = el('div', 'field-group');
  shipStatusGrp.append(el('label', '', 'Shipment Status'));
  const shipStatusSel = el('select', 'field-control');
  shipStatusSel.setAttribute('aria-label', 'Shipment Status');
  for (const st of SHIPMENT_STATUS_OPTIONS) {
    const opt = el('option', '', st.replace(/_/g, ' '));
    opt.value = st;
    if (shipment.status === st) opt.selected = true;
    shipStatusSel.appendChild(opt);
  }
  shipStatusGrp.appendChild(shipStatusSel);

  const shipUrlGrp = el('div', 'field-group');
  shipUrlGrp.append(el('label', '', 'Tracking URL (optional)'));
  const shipUrlInput = el('input', 'field-control');
  shipUrlInput.setAttribute('aria-label', 'Tracking URL (optional)');
  shipUrlInput.value = shipment.tracking_url || '';
  shipUrlInput.placeholder = 'https://track.example.com/...';
  shipUrlGrp.appendChild(shipUrlInput);

  const shipBtnWrap = el('div', 'field-group is-full');
  const shipBtn = el('button', 'btn btn-secondary', 'Save Courier & Tracking');
  shipBtn.type = 'submit';
  shipBtnWrap.appendChild(shipBtn);

  shipForm.append(courierGrp, trackGrp, shipStatusGrp, shipUrlGrp, shipBtnWrap);
  shipForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setBanner('');
    shipBtn.disabled = true;
    try {
      await adminAssignShipment({
        client: state.runtime.client,
        orderId: order.id,
        courierName: courierInput.value,
        trackingNumber: trackInput.value,
        trackingUrl: shipUrlInput.value,
        status: shipStatusSel.value,
      });
      await reloadAllAdminData();
      showToast(dom.toastRegion, `Shipment tracking saved for ${order.order_number}.`);
    } catch (err) {
      setBanner(err?.message || 'Unable to save shipment details.');
    } finally {
      shipBtn.disabled = false;
    }
  });
  root.appendChild(shipForm);

  // 4. Optional Demo Refund Recording (when paid or partially refunded)
  const remainingMinor = Math.max(0, (payment.amount_minor || 0) - (payment.refunded_minor || 0));
  if (['paid', 'partially_refunded'].includes(order.payment_status) && remainingMinor > 0) {
    const refundForm = el('form', 'admin-subcard orders-stack');
    refundForm.appendChild(
      el('strong', 'choice-card-title', `Record Simulated Refund (Remaining ${formatMinorCurrency(remainingMinor, order.currency)})`)
    );
    const row = el('div', 'inline-controls');
    const amtInput = el('input', 'field-control');
    amtInput.type = 'number';
    amtInput.min = '1';
    amtInput.max = String(remainingMinor);
    amtInput.value = String(remainingMinor);
    amtInput.setAttribute('aria-label', `Refund amount in minor units for ${order.order_number}`);
    amtInput.style.width = '140px';
    const reasonInput = el('input', 'field-control');
    reasonInput.type = 'text';
    reasonInput.required = true;
    reasonInput.placeholder = 'Demo refund reason (min 3 chars)';
    reasonInput.setAttribute('aria-label', `Demo refund reason for ${order.order_number}`);
    reasonInput.style.flex = '1 1 180px';
    const refundBtn = el('button', 'btn-danger-outline', 'Record Demo Refund');
    refundBtn.type = 'submit';
    row.append(amtInput, reasonInput, refundBtn);
    refundForm.appendChild(row);
    refundForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setBanner('');
      refundBtn.disabled = true;
      try {
        await adminRecordOrderRefund({
          client: state.runtime.client,
          orderId: order.id,
          refundMinor: Number(amtInput.value),
          reason: reasonInput.value,
        });
        await reloadAllAdminData();
        showToast(dom.toastRegion, `Demo refund recorded for ${order.order_number}.`);
      } catch (err) {
        setBanner(err?.message || 'Unable to record refund.');
      } finally {
        refundBtn.disabled = false;
      }
    });
    root.appendChild(refundForm);
  }

  // 5. Status & Ledger Audit Trail
  const txs = order.payment_transactions || [];
  if (txs.length > 0) {
    const txBox = el('div', 'admin-subcard');
    txBox.appendChild(el('strong', 'choice-card-title', 'Payment Transaction Ledger (Demo)'));
    const list = el('ul', 'timeline-list');
    for (const tx of txs) {
      const li = el('li', 'timeline-item');
      li.append(
        el('div', 'timeline-title', `${tx.event_type} · ${tx.status.toUpperCase()} (${formatMinorCurrency(tx.amount_minor, tx.currency)})`),
        el('div', 'timeline-time', `${tx.transaction_ref} · ${new Date(tx.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`)
      );
      list.appendChild(li);
    }
    txBox.appendChild(list);
    root.appendChild(txBox);
  }

  dom.orderDetail.replaceChildren(root);
}

function updatePricePreview() {
  if (!dom.prodPricePreview || !dom.prodPricePoisha) return;
  const val = Number(dom.prodPricePoisha.value);
  dom.prodPricePreview.textContent =
    Number.isInteger(val) && val >= 0 ? `(${formatMinorCurrency(val, 'BDT')})` : '';
}

function populateProductCategoryDropdown() {
  if (!dom.prodCategory) return;
  const frag = document.createDocumentFragment();
  for (const cat of state.categories) {
    const opt = el('option', '', `${cat.name}${cat.is_active === false ? ' (Inactive)' : ''}`);
    opt.value = cat.id;
    frag.appendChild(opt);
  }
  dom.prodCategory.replaceChildren(frag);
}

function resetProductForm() {
  if (!dom.productForm) return;
  dom.productForm.reset();
  dom.prodId.value = '';
  if (dom.prodSlug) dom.prodSlug.dataset.userEdited = 'false';
  dom.prodFormHeading.textContent = 'Add New Product';
  dom.prodWeight.value = '500';
  dom.prodStock.value = '10';
  dom.prodLowStock.value = '5';
  dom.prodActive.checked = true;
  dom.prodOversized.checked = false;
  dom.prodStock.disabled = false;
  updatePricePreview();
  dom.productForm.hidden = true;
}

function openProductForEdit(prod) {
  if (!dom.productForm || !prod) return;
  dom.prodId.value = prod.id;
  if (dom.prodSlug) dom.prodSlug.dataset.userEdited = 'true';
  dom.prodFormHeading.textContent = `Edit Product: ${prod.sku}`;
  dom.prodTitle.value = prod.title || '';
  dom.prodSku.value = prod.sku || '';
  dom.prodSlug.value = prod.slug || '';
  dom.prodCategory.value = prod.category_id || state.categories[0]?.id || '';
  dom.prodPricePoisha.value = String(prod.base_price_poisha ?? 0);
  dom.prodComparePoisha.value =
    prod.compare_at_base_price_poisha != null ? String(prod.compare_at_base_price_poisha) : '';
  dom.prodUsdCents.value = prod.usd_override_cents != null ? String(prod.usd_override_cents) : '';
  dom.prodWeight.value = String(prod.weight_grams ?? 500);
  dom.prodStock.value = String(prod.stock_qty ?? 0);
  dom.prodLowStock.value = String(prod.low_stock_threshold ?? 5);
  dom.prodShippingClass.value = prod.shipping_class || 'standard';
  const primaryImg = (prod.product_images || []).find((i) => i.is_primary) || (prod.product_images || [])[0];
  dom.prodImageUrl.value = primaryImg?.image_url || '';
  dom.prodDescription.value = prod.description || '';
  dom.prodActive.checked = prod.is_active !== false;
  dom.prodOversized.checked = Boolean(prod.is_oversized);
  updatePricePreview();
  dom.productForm.hidden = false;
  dom.prodTitle.focus();
}

function renderProductsTab() {
  populateProductCategoryDropdown();

  const q = state.productSearch.trim().toLowerCase();
  const filtered = state.products.filter((p) => {
    if (state.productFilter === 'active' && p.is_active === false) return false;
    if (state.productFilter === 'inactive' && p.is_active !== false) return false;
    if (state.productFilter === 'low_stock' && p.stock_qty > (p.low_stock_threshold ?? 5)) return false;
    if (!q) return true;
    return (
      String(p.title || '').toLowerCase().includes(q) ||
      String(p.sku || '').toLowerCase().includes(q) ||
      String(p.categories?.name || '').toLowerCase().includes(q)
    );
  });

  if (dom.productsList) {
    if (filtered.length === 0) {
      dom.productsList.replaceChildren(el('p', 'choice-card-meta', 'No catalog products match the filter.'));
    } else {
      const frag = document.createDocumentFragment();
      for (const prod of filtered) {
        const card = el('article', 'choice-card');
        card.style.flexDirection = 'column';

        const top = el('div', 'choice-card-top');
        const title = el('strong', 'choice-card-title', `${prod.title} (${prod.sku})`);
        const badges = el('div', 'inline-controls');
        badges.append(
          el('span', prod.is_active ? 'status-badge is-paid' : 'status-badge is-danger', prod.is_active ? 'Active' : 'Inactive'),
          el(
            'span',
            prod.stock_qty <= 0 ? 'status-badge is-danger' : prod.stock_qty <= (prod.low_stock_threshold ?? 5) ? 'status-badge is-warning' : 'section-step-tag',
            `Stock: ${prod.stock_qty}`
          ),
          el('strong', '', formatMinorCurrency(prod.base_price_poisha, 'BDT'))
        );
        top.append(title, badges);

        const meta = el(
          'span',
          'choice-card-meta',
          `Category: ${prod.categories?.name || 'Uncategorized'} · Slug: ${prod.slug} · Weight: ${prod.weight_grams}g`
        );

        const controls = el('div', 'inline-controls');
        controls.style.marginTop = '0.5rem';

        const editBtn = el('button', 'btn btn-secondary', 'Edit');
        editBtn.type = 'button';
        editBtn.addEventListener('click', () => openProductForEdit(prod));

        const toggleBtn = el('button', 'btn btn-secondary', prod.is_active ? 'Deactivate' : 'Activate');
        toggleBtn.type = 'button';
        toggleBtn.addEventListener('click', async () => {
          setBanner('');
          toggleBtn.disabled = true;
          try {
            const res = await adminSetProductActive({
              client: state.runtime.client,
              productId: prod.id,
              isActive: !prod.is_active,
            });
            await reloadAllAdminData();
            showToast(dom.toastRegion, `${res.sku} is now ${res.is_active ? 'Active' : 'Inactive'}.`);
          } catch (err) {
            setBanner(err?.message || 'Unable to toggle product availability.');
          } finally {
            toggleBtn.disabled = false;
          }
        });

        const deltaInput = el('input', 'field-control');
        deltaInput.type = 'number';
        deltaInput.placeholder = '+/- stock';
        deltaInput.setAttribute('aria-label', `Stock quantity delta for ${prod.sku}`);
        deltaInput.style.width = '105px';

        const reasonInput = el('input', 'field-control');
        reasonInput.type = 'text';
        reasonInput.placeholder = 'Stock adjustment reason';
        reasonInput.setAttribute('aria-label', `Stock adjustment reason for ${prod.sku}`);
        reasonInput.style.flex = '1 1 160px';

        const stockBtn = el('button', 'btn btn-primary', 'Adjust Stock');
        stockBtn.type = 'button';
        stockBtn.addEventListener('click', async () => {
          setBanner('');
          stockBtn.disabled = true;
          try {
            const res = await adminAdjustProductStock({
              client: state.runtime.client,
              productId: prod.id,
              delta: Number(deltaInput.value),
              reason: reasonInput.value,
            });
            await reloadAllAdminData();
            showToast(dom.toastRegion, `Stock for ${prod.sku} updated to ${res.new_stock}.`);
          } catch (err) {
            setBanner(err?.message || 'Unable to adjust stock.');
          } finally {
            stockBtn.disabled = false;
          }
        });

        controls.append(editBtn, toggleBtn, deltaInput, reasonInput, stockBtn);
        card.append(top, meta, controls);
        frag.appendChild(card);
      }
      dom.productsList.replaceChildren(frag);
    }
  }

  if (dom.categoriesList) {
    const frag = document.createDocumentFragment();
    for (const cat of state.categories) {
      const tile = el('div', 'choice-card');
      const body = el('div', 'choice-card-body');
      const top = el('div', 'choice-card-top');
      top.append(
        el('strong', 'choice-card-title', cat.name),
        el('span', 'section-step-tag', cat.slug)
      );
      body.append(top, el('span', 'choice-card-meta', `Order ${cat.display_order} · ${cat.is_active ? 'Active' : 'Inactive'}`));

      const catActions = el('div', 'inline-controls');
      const editCatBtn = el('button', 'btn btn-secondary', 'Edit');
      editCatBtn.type = 'button';
      editCatBtn.addEventListener('click', () => {
        dom.catId.value = cat.id;
        dom.catName.value = cat.name;
        dom.catSlug.value = cat.slug;
        dom.catOrder.value = String(cat.display_order ?? 10);
        if (dom.catActive) dom.catActive.checked = cat.is_active !== false;
        dom.catName.focus();
      });
      const toggleCatBtn = el('button', 'btn btn-secondary', cat.is_active !== false ? 'Deactivate' : 'Activate');
      toggleCatBtn.type = 'button';
      toggleCatBtn.addEventListener('click', async () => {
        setBanner('');
        toggleCatBtn.disabled = true;
        try {
          await adminUpsertCategory({
            client: state.runtime.client,
            categoryId: cat.id,
            name: cat.name,
            slug: cat.slug,
            displayOrder: cat.display_order ?? 10,
            isActive: !(cat.is_active !== false),
          });
          await reloadAllAdminData();
          showToast(dom.toastRegion, `Category "${cat.name}" ${cat.is_active !== false ? 'deactivated' : 'activated'}.`);
        } catch (err) {
          setBanner(err?.message || 'Unable to toggle category status.');
        } finally {
          toggleCatBtn.disabled = false;
        }
      });
      catActions.append(editCatBtn, toggleCatBtn);
      tile.append(body, catActions);
      frag.appendChild(tile);
    }
    dom.categoriesList.replaceChildren(frag);
  }
}

function renderCustomersTab() {
  if (!dom.customersList) return;
  const q = state.customerSearch.trim().toLowerCase();
  const filtered = state.customers.filter((c) => {
    if (!q) return true;
    return (
      String(c.full_name || '').toLowerCase().includes(q) ||
      String(c.email || '').toLowerCase().includes(q) ||
      String(c.role || '').toLowerCase().includes(q)
    );
  });

  if (filtered.length === 0) {
    dom.customersList.replaceChildren(el('p', 'choice-card-meta', 'No matching accounts found.'));
    return;
  }

  const table = el('table', 'admin-table');
  const thead = document.createElement('thead');
  const htr = document.createElement('tr');
  for (const label of ['Name', 'Email', 'Phone', 'Role', 'Status', 'Joined']) {
    const th = document.createElement('th');
    th.textContent = label;
    htr.appendChild(th);
  }
  thead.appendChild(htr);
  const tbody = document.createElement('tbody');
  for (const user of filtered) {
    const tr = document.createElement('tr');
    for (const val of [
      user.full_name || 'Customer',
      user.email || '--',
      user.phone || '--',
      user.role || 'customer',
      user.is_active === false ? 'Inactive' : 'Active',
      new Date(user.created_at).toLocaleDateString('en-US', { dateStyle: 'medium' }),
    ]) {
      const td = document.createElement('td');
      td.textContent = val;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  dom.customersList.replaceChildren(table);
}

function renderSettingsTab() {
  const settings = state.settingsData?.settings;
  if (!settings) return;
  if (dom.settingCodEnabled) dom.settingCodEnabled.checked = Boolean(settings.cod_enabled);
  if (dom.settingDemoPaymentsEnabled) {
    dom.settingDemoPaymentsEnabled.checked = settings.demo_payments_enabled !== false;
  }
  if (dom.settingRealDisabled) dom.settingRealDisabled.checked = Boolean(settings.online_payment_enabled);
  if (dom.settingRealNote) {
    dom.settingRealNote.textContent = `Locked ${Boolean(settings.online_payment_enabled)} (mode: ${settings.online_payment_mode || 'sandbox'}). Real gateway processing is permanently disabled.`;
  }

  if (dom.rulesSummary) {
    const frag = document.createDocumentFragment();
    const rates = state.settingsData?.currencyRates || [];
    const rate =
      rates.find((r) => r.target_currency === 'USD' && r.is_active !== false) ||
      rates.find((r) => r.target_currency === 'USD') ||
      rates[0];
    const taxRow = el('div', 'choice-card');
    taxRow.style.flexDirection = 'column';
    taxRow.append(
      el('strong', 'choice-card-title', 'Authoritative Pricing & Currency Rules'),
      el('span', 'choice-card-meta', `Domestic Tax: ${(settings.tax_rate_bps ?? 500) / 100}% · International Export Tax: ${(settings.international_tax_rate_bps ?? 0) / 100}%`),
      el('span', 'choice-card-meta', `Default Exchange Rate: 1 USD = ${rate?.bdt_per_unit ?? 120} BDT`)
    );
    frag.appendChild(taxRow);

    const shipCard = el('div', 'choice-card');
    shipCard.style.flexDirection = 'column';
    shipCard.append(el('strong', 'choice-card-title', 'Active Shipping Zones, Methods & Shipping Rates'));
    for (const z of state.settingsData?.zones || []) {
      shipCard.appendChild(
        el('span', 'choice-card-meta', `Zone: ${z.name || z.code} (${z.code})`)
      );
    }
    for (const m of state.settingsData?.methods || []) {
      shipCard.appendChild(
        el('span', 'choice-card-meta', `Method: ${m.name} (${m.scope} · ${m.transport_mode}) · ${m.supports_cod ? 'COD Eligible' : 'Online Demo Only'}`)
      );
    }
    for (const r of state.settingsData?.shippingRates || []) {
      shipCard.appendChild(
        el(
          'span',
          'choice-card-meta',
          formatAdminShippingRateSummary(r, {
            zones: state.settingsData?.zones,
            methods: state.settingsData?.methods,
          })
        )
      );
    }
    frag.appendChild(shipCard);
    dom.rulesSummary.replaceChildren(frag);
  }
}

async function reloadAllAdminData() {
  if (!state.runtime?.client) return;
  setBanner('');
  const client = state.runtime.client;
  const [orders, catalogOverview, customers, settingsData] = await Promise.all([
    adminFetchOrdersForManagement({ client, limit: 150 }),
    adminFetchCatalogOverview({ client }),
    adminFetchCustomers({ client, limit: 150 }),
    adminFetchStoreSettings({ client }),
  ]);

  state.orders = orders;
  state.products = catalogOverview.products;
  state.categories = catalogOverview.categories;
  state.customers = customers;
  state.settingsData = settingsData;

  renderOverview();
  renderOrdersTab();
  renderProductsTab();
  renderCustomersTab();
  renderSettingsTab();

  if (orders.some((o) => o._migration012Pending)) {
    setBanner(
      'Compatibility Notice: Existing 001–011 orders loaded. Simulated demo payment ledger & admin COD collection require applying Migration 012.',
      'error'
    );
  }
}

function bindEvents() {
  dom.tabsWrap?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-admin-tab]');
    if (!btn) return;
    switchTab(btn.dataset.adminTab);
  });

  dom.refreshAllBtn?.addEventListener('click', async () => {
    dom.refreshAllBtn.disabled = true;
    try {
      await reloadAllAdminData();
      showToast(dom.toastRegion, 'Admin data refreshed.');
    } catch (err) {
      setBanner(err?.message || 'Unable to refresh admin data.');
    } finally {
      dom.refreshAllBtn.disabled = false;
    }
  });

  dom.orderSearch?.addEventListener('input', (e) => {
    state.orderSearch = e.target.value;
    renderOrdersTab();
  });
  dom.orderStatusFilter?.addEventListener('change', (e) => {
    state.orderStatusFilter = e.target.value;
    renderOrdersTab();
  });
  dom.orderChannelFilter?.addEventListener('change', (e) => {
    state.orderChannelFilter = e.target.value;
    renderOrdersTab();
  });

  dom.productSearch?.addEventListener('input', (e) => {
    state.productSearch = e.target.value;
    renderProductsTab();
  });
  dom.productFilter?.addEventListener('change', (e) => {
    state.productFilter = e.target.value;
    renderProductsTab();
  });
  dom.newProductBtn?.addEventListener('click', () => {
    resetProductForm();
    dom.prodCategory.value = state.categories[0]?.id || '';
    dom.productForm.hidden = false;
    dom.prodTitle.focus();
  });
  dom.prodCancelBtn?.addEventListener('click', resetProductForm);
  dom.prodPricePoisha?.addEventListener('input', updatePricePreview);
  dom.prodSlug?.addEventListener('input', () => {
    dom.prodSlug.dataset.userEdited = dom.prodSlug.value.trim() ? 'true' : 'false';
  });
  dom.prodTitle?.addEventListener('input', () => {
    if (!dom.prodId.value && dom.prodSlug?.dataset.userEdited !== 'true') {
      dom.prodSlug.value = dom.prodTitle.value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    }
  });
  dom.catSlug?.addEventListener('input', () => {
    dom.catSlug.dataset.userEdited = dom.catSlug.value.trim() ? 'true' : 'false';
  });
  dom.catName?.addEventListener('input', () => {
    if (!dom.catId?.value && dom.catSlug?.dataset.userEdited !== 'true') {
      dom.catSlug.value = dom.catName.value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    }
  });

  dom.productForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setBanner('');
    dom.prodSaveBtn.disabled = true;
    try {
      const saved = await adminUpsertProduct({
        client: state.runtime.client,
        productId: dom.prodId.value.trim() || null,
        input: {
          title: dom.prodTitle.value,
          sku: dom.prodSku.value,
          slug: dom.prodSlug.value,
          categoryId: dom.prodCategory.value,
          basePricePoisha: dom.prodPricePoisha.value,
          compareAtBasePricePoisha: dom.prodComparePoisha.value,
          usdOverrideCents: dom.prodUsdCents.value,
          weightGrams: dom.prodWeight.value,
          stockQty: dom.prodStock.value,
          lowStockThreshold: dom.prodLowStock.value,
          shippingClass: dom.prodShippingClass.value,
          imageUrl: dom.prodImageUrl.value,
          description: dom.prodDescription.value,
          isActive: dom.prodActive.checked,
          isOversized: dom.prodOversized.checked,
          isDemo: true,
        },
      });

      let uploadWarning = '';
      const file = dom.prodImageFile?.files?.[0];
      if (file && saved?.id) {
        try {
          await adminUploadProductImage({
            client: state.runtime.client,
            productId: saved.id,
            file,
            altText: saved.title,
          });
        } catch (imgErr) {
          uploadWarning = imgErr?.message || 'Image upload failed.';
        }
      }

      resetProductForm();
      await reloadAllAdminData();
      if (uploadWarning) {
        setBanner(`Product "${saved.title}" was saved, but image upload failed: ${uploadWarning}`, 'error');
      } else {
        showToast(dom.toastRegion, `Product "${saved.title}" saved.`);
      }
    } catch (err) {
      setBanner(err?.message || 'Unable to save product.');
    } finally {
      dom.prodSaveBtn.disabled = false;
    }
  });

  dom.catForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setBanner('');
    dom.catSaveBtn.disabled = true;
    try {
      const saved = await adminUpsertCategory({
        client: state.runtime.client,
        categoryId: dom.catId.value.trim() || null,
        name: dom.catName.value,
        slug: dom.catSlug.value,
        displayOrder: dom.catOrder.value,
        isActive: dom.catActive ? dom.catActive.checked : true,
      });
      dom.catForm.reset();
      dom.catId.value = '';
      dom.catOrder.value = '10';
      if (dom.catActive) dom.catActive.checked = true;
      await reloadAllAdminData();
      showToast(dom.toastRegion, `Category "${saved.name}" saved.`);
    } catch (err) {
      setBanner(err?.message || 'Unable to save category.');
    } finally {
      dom.catSaveBtn.disabled = false;
    }
  });

  dom.customerSearch?.addEventListener('input', (e) => {
    state.customerSearch = e.target.value;
    renderCustomersTab();
  });

  dom.settingsForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setBanner('');
    dom.settingsSaveBtn.disabled = true;
    try {
      await adminUpdateDemoPaymentSettings({
        client: state.runtime.client,
        codEnabled: dom.settingCodEnabled.checked,
        demoPaymentsEnabled: dom.settingDemoPaymentsEnabled.checked,
      });
      await reloadAllAdminData();
      setBanner('Demo payment settings saved cleanly (real payments remain permanently disabled).', 'success');
      showToast(dom.toastRegion, 'Store demo payment settings saved.');
    } catch (err) {
      setBanner(err?.message || 'Unable to save settings.');
    } finally {
      dom.settingsSaveBtn.disabled = false;
    }
  });

  dom.signoutBtn?.addEventListener('click', async () => {
    await signOutSession();
    globalThis.location.href = buildPageLink('index.html');
  });
}

async function initAdminPage() {
  dom = queryDom();
  bindEvents();

  if (dom.brandLink) dom.brandLink.href = buildPageLink('index.html');
  if (dom.storeLink) dom.storeLink.href = buildPageLink('index.html');
  if (dom.accountLink) dom.accountLink.href = buildPageLink('account.html');
  if (dom.ordersLink) dom.ordersLink.href = buildPageLink('orders.html');

  state.runtime = await getSupabaseRuntime();
  if (!state.runtime.configured || !state.runtime.client) {
    showStatusCard(
      'Supabase Connection Required',
      'Admin operations require connecting your Supabase project (?local_config=1).',
      isLocalHostname() ? './admin.html?local_config=1' : buildPageLink('index.html'),
      isLocalHostname() ? 'Connect Local Supabase (?local_config=1)' : 'Back to Storefront',
      isLocalHostname() ? { href: buildPageLink('index.html'), label: 'Back to Storefront' } : null
    );
    return;
  }

  let resolveFirstSession;
  const firstSessionReady = new Promise((res) => {
    resolveFirstSession = res;
  });

  subscribeSession((snap) => {
    state.session = snap;
    if (snap?.initialized) resolveFirstSession(snap);
  });

  const snap = await initSessionManager({ runtimeOverride: state.runtime });
  await firstSessionReady;

  const gate = assertAdminSession(snap);
  if (!gate.authorized) {
    const authHref = `${buildPageLink('auth.html', `next=${encodeURIComponent(buildPageLink('admin.html'))}`)}#login`;
    if (gate.code === 'UNAUTHENTICATED') {
      if (dom.signinLink) {
        dom.signinLink.hidden = false;
        dom.signinLink.href = authHref;
      }
      showStatusCard(
        'Admin Sign In Required',
        'Please sign in with an authorized administrator account (`profiles.role = admin`) to open Admin Dashboard.',
        authHref,
        'Admin Sign In',
        { href: buildPageLink('index.html'), label: 'Back to Storefront' }
      );
      return;
    }

    if (dom.signoutBtn) dom.signoutBtn.hidden = false;
    if (dom.identityBadge) {
      dom.identityBadge.hidden = false;
      dom.identityBadge.textContent = 'Access Denied · Customer Role';
    }
    showStatusCard(
      'Access Denied — Administrator Role Required',
      gate.reason,
      buildPageLink('index.html'),
      'Return to Storefront',
      { href: buildPageLink('account.html'), label: 'Go to My Account' }
    );
    return;
  }

  if (dom.signoutBtn) dom.signoutBtn.hidden = false;
  if (dom.identityBadge) {
    dom.identityBadge.hidden = false;
    dom.identityBadge.textContent = `Admin · ${snap.profile?.full_name || snap.user?.email || 'Operator'}`;
  }
  if (dom.refreshAllBtn) dom.refreshAllBtn.hidden = false;

  dom.statusBox.hidden = true;
  dom.workspace.hidden = false;
  await reloadAllAdminData();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdminPage, { once: true });
  } else {
    initAdminPage();
  }
}
