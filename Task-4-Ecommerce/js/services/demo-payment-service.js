import { SIMULATION_NOTICE } from '../checkout.js';
import { parseValidUuid } from '../utils.js';

export { SIMULATION_NOTICE };

export const SUPPORTED_PAYMENT_CHANNELS = Object.freeze([
  'cod',
  'bkash',
  'nagad',
  'rocket',
  'visa',
  'mastercard',
]);

export const DEMO_PAYMENT_METHODS = Object.freeze({
  cod: Object.freeze({
    channel: 'cod',
    method: 'cod',
    name: 'Cash on Delivery (COD) — Demo',
    shortName: 'COD (Demo)',
    subtitle: 'Pay upon simulated delivery confirmation (Bangladesh domestic orders)',
    badgeText: 'COD · Uncollected (Demo)',
    kind: 'cod',
    accent: '#18181B',
    regions: Object.freeze(['BD']),
    currencies: Object.freeze(['BDT']),
    requiresSupportsCod: true,
    fixtureHint: 'No advance payment. Admin simulates COD collection after delivery.',
  }),
  bkash: Object.freeze({
    channel: 'bkash',
    method: 'online',
    name: 'bKash — Demo',
    shortName: 'bKash (Demo)',
    subtitle: 'Simulated bKash mobile wallet checkout screen (BDT)',
    badgeText: 'bKash Demo Wallet',
    kind: 'wallet',
    accent: '#E2136E',
    regions: Object.freeze(['BD']),
    currencies: Object.freeze(['BDT']),
    requiresSupportsCod: false,
    fixtureWallet: '01700-000000 (Demo Test Wallet)',
    fixtureHint: 'Demo mobile wallet simulation only. Never enter a real bKash PIN.',
  }),
  nagad: Object.freeze({
    channel: 'nagad',
    method: 'online',
    name: 'Nagad — Demo',
    shortName: 'Nagad (Demo)',
    subtitle: 'Simulated Nagad digital wallet checkout screen (BDT)',
    badgeText: 'Nagad Demo Wallet',
    kind: 'wallet',
    accent: '#EC5B24',
    regions: Object.freeze(['BD']),
    currencies: Object.freeze(['BDT']),
    requiresSupportsCod: false,
    fixtureWallet: '01800-000000 (Demo Test Wallet)',
    fixtureHint: 'Demo mobile wallet simulation only. Never enter a real Nagad PIN.',
  }),
  rocket: Object.freeze({
    channel: 'rocket',
    method: 'online',
    name: 'Rocket — Demo',
    shortName: 'Rocket (Demo)',
    subtitle: 'Simulated DBBL Rocket mobile wallet checkout screen (BDT)',
    badgeText: 'Rocket Demo Wallet',
    kind: 'wallet',
    accent: '#8C3494',
    regions: Object.freeze(['BD']),
    currencies: Object.freeze(['BDT']),
    requiresSupportsCod: false,
    fixtureWallet: '01900-000000-0 (Demo Test Wallet)',
    fixtureHint: 'Demo mobile wallet simulation only. Never enter a real Rocket PIN.',
  }),
  visa: Object.freeze({
    channel: 'visa',
    method: 'online',
    name: 'Visa — Demo',
    shortName: 'Visa (Demo)',
    subtitle: 'Simulated Visa card confirmation screen (No credentials collected)',
    badgeText: 'Visa Demo Card',
    kind: 'card',
    accent: '#1A1F71',
    regions: Object.freeze(['BD', 'INTL']),
    currencies: Object.freeze(['BDT', 'USD']),
    requiresSupportsCod: false,
    fixtureCardLabel: 'Visa Test Fixture •••• 4242',
    fixtureHint:
      'No real card numbers, CVV, expiry, or credentials are collected or transmitted.',
  }),
  mastercard: Object.freeze({
    channel: 'mastercard',
    method: 'online',
    name: 'Mastercard — Demo',
    shortName: 'Mastercard (Demo)',
    subtitle: 'Simulated Mastercard confirmation screen (No credentials collected)',
    badgeText: 'Mastercard Demo Card',
    kind: 'card',
    accent: '#EB001B',
    regions: Object.freeze(['BD', 'INTL']),
    currencies: Object.freeze(['BDT', 'USD']),
    requiresSupportsCod: false,
    fixtureCardLabel: 'Mastercard Test Fixture •••• 5555',
    fixtureHint:
      'No real card numbers, CVV, expiry, or credentials are collected or transmitted.',
  }),
});

const FORBIDDEN_CREDENTIAL_KEY_RE =
  /^(card_?number|pan|cvv|cvc|expiry|exp_?month|exp_?year|pin|mpin|card_?secret|secret_?key)$/i;

/**
 * Guard against any caller attempting to pass card numbers, CVVs, expiries, or PINs.
 */
export function assertNoSensitivePaymentFields(payload) {
  if (!payload || typeof payload !== 'object') {
    return;
  }
  const stack = [payload];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;
    for (const [key, value] of Object.entries(current)) {
      if (FORBIDDEN_CREDENTIAL_KEY_RE.test(key)) {
        throw new Error(
          `SECURITY BLOCKED: Sensitive payment field "${key}" must never be collected or transmitted in Demo Mode.`
        );
      }
      if (value && typeof value === 'object') {
        stack.push(value);
      }
    }
  }
}

export function isValidDemoTransactionRef(ref) {
  if (typeof ref !== 'string') return false;
  const clean = ref.trim();
  return /^DEMO-[A-Z0-9]{2,16}-\d{8}-\d{4,}$/.test(clean);
}

export function generateIdempotencyKey(prefix = 'ab-demo') {
  const cleanPrefix = String(prefix || 'ab').replace(/[^a-z0-9-]/gi, '').slice(0, 16) || 'ab';
  if (globalThis.crypto?.randomUUID) {
    return `${cleanPrefix}-${globalThis.crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${cleanPrefix}-${Date.now()}-${rand}`;
}

/**
 * Determine eligible demo payment methods strictly enforcing Bangladesh (BDT)
 * vs International (USD) rules.
 */
export function getEligiblePaymentMethods({
  countryCode = 'BD',
  currency = 'BDT',
  supportsCod = true,
} = {}) {
  const normalizedCountry = String(countryCode || 'BD').trim().toUpperCase();
  const normalizedCurrency = String(currency || 'BDT').trim().toUpperCase();
  const isBangladeshDomestic = normalizedCountry === 'BD' && normalizedCurrency === 'BDT';

  if (!isBangladeshDomestic) {
    return [DEMO_PAYMENT_METHODS.visa, DEMO_PAYMENT_METHODS.mastercard];
  }

  const methods = [];
  if (supportsCod !== false) {
    methods.push(DEMO_PAYMENT_METHODS.cod);
  }
  methods.push(
    DEMO_PAYMENT_METHODS.bkash,
    DEMO_PAYMENT_METHODS.nagad,
    DEMO_PAYMENT_METHODS.rocket,
    DEMO_PAYMENT_METHODS.visa,
    DEMO_PAYMENT_METHODS.mastercard
  );
  return methods;
}

export function isMethodEligibleForContext(channel, context) {
  const clean = String(channel || '').trim().toLowerCase();
  return getEligiblePaymentMethods(context).some((m) => m.channel === clean);
}

export function getPaymentMethodDisplay(channel) {
  const clean = String(channel || '').trim().toLowerCase();
  return (
    DEMO_PAYMENT_METHODS[clean] || {
      channel: clean || 'unknown',
      method: clean === 'cod' ? 'cod' : 'online',
      name: clean ? `${clean.toUpperCase()} — Demo` : 'Demo Payment',
      shortName: clean ? clean.toUpperCase() : 'Demo',
      accent: '#18181B',
      kind: 'wallet',
    }
  );
}

export function formatPaymentStatusLabel(paymentStatus, paymentMethod = 'online', isDemo = true) {
  const st = String(paymentStatus || '').trim().toLowerCase();
  const demoTag = isDemo ? 'Demo' : 'Live';
  switch (st) {
    case 'unpaid':
      return paymentMethod === 'cod'
        ? `Pending / Uncollected (${demoTag} COD)`
        : `Unpaid (${demoTag})`;
    case 'pending':
      return `Awaiting Payment (${demoTag})`;
    case 'paid':
      return paymentMethod === 'cod'
        ? `COD Collected (${demoTag} — No Real Money)`
        : `Paid (${demoTag} — No Real Money)`;
    case 'failed':
      return `Payment Failed (${demoTag})`;
    case 'cancelled':
      return `Payment Cancelled (${demoTag})`;
    case 'refunded':
      return `Refunded (${demoTag})`;
    case 'partially_refunded':
      return `Partially Refunded (${demoTag})`;
    default:
      return st ? st.replace(/_/g, ' ') : 'Pending';
  }
}

export function formatOrderStatusLabel(orderStatus) {
  const map = {
    pending_payment: 'Awaiting Demo Payment',
    confirmed: 'Confirmed',
    processing: 'Processing',
    packed: 'Packed',
    shipped: 'Shipped',
    out_for_delivery: 'Out for Delivery',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
    return_requested: 'Return Requested',
    returned: 'Returned',
    refunded: 'Refunded',
  };
  return map[orderStatus] || String(orderStatus || 'unknown').replace(/_/g, ' ');
}

/**
 * Detect whether a Supabase / PostgREST error specifically indicates missing Migration 012 artifacts.
 */
export function isMissingMigration012Error(err) {
  const raw = String(err?.message || err || '').trim();
  const code = String(err?.code || '').trim().toUpperCase();
  const lower = raw.toLowerCase();

  if (
    code === 'PGRST202' &&
    (lower.includes('create_order_atomic') ||
      lower.includes('demo_initiate_payment') ||
      lower.includes('demo_complete_payment') ||
      lower.includes('admin_mark_cod_collected') ||
      lower.includes('could not find the function'))
  ) {
    return true;
  }

  return (
    ((code === 'PGRST205' || code === 'PGRST200' || code === '42P01' || code === '42703') &&
      (lower.includes('payment_transactions') ||
        lower.includes('payment_channel') ||
        lower.includes('demo_payments_enabled') ||
        lower.includes('collected_at') ||
        lower.includes('collection_note'))) ||
    (lower.includes('payment_transactions') &&
      (lower.includes('does not exist') || lower.includes('schema cache') || lower.includes('relationship'))) ||
    lower.includes('column "payment_channel"') ||
    (lower.includes('demo_initiate_payment') && lower.includes('schema cache'))
  );
}

/**
 * Translate PostgREST / PostgreSQL RPC errors into actionable customer-safe messages
 * while preserving diagnostic visibility via console.error and never hiding non-012 errors.
 */
export function formatCheckoutRpcError(err, fallback = 'Unable to complete demo payment request.') {
  const raw = String(err?.message || err || '').trim();
  const lower = raw.toLowerCase();

  if (isMissingMigration012Error(err)) {
    return 'Demo checkout database functions (Migration 012) are not applied to this Supabase project yet. Your cart has been preserved — apply Migration 012 before placing live demo orders.';
  }
  if (lower.includes('insufficient stock')) {
    return raw;
  }
  if (lower.includes('authentication required') || lower.includes('jwt')) {
    return 'Your sign-in session expired or is missing. Please sign in again to continue.';
  }
  if (lower.includes('demo_payments_enabled') || lower.includes('disabled in store settings')) {
    return raw;
  }
  if (lower.includes('only eligible for bangladesh') || lower.includes('unsupported in current currency')) {
    return raw;
  }
  return raw || fallback;
}

/**
 * Place an order atomically on Supabase using authoritative server pricing & stock reservation.
 */
export async function createOrderWithDemoPayment({
  client,
  addressId,
  paymentChannel,
  shippingMethodId = null,
  requestedCurrency = 'BDT',
  customerNote = '',
  items = null,
  idempotencyKey = generateIdempotencyKey('order'),
}) {
  if (!client) {
    throw new Error('Authenticated Supabase session is required to place an order.');
  }
  assertNoSensitivePaymentFields({ customerNote, items });

  const validAddressId = parseValidUuid(addressId);
  if (!validAddressId) {
    throw new Error('Please select or save a valid shipping address.');
  }

  const meta = DEMO_PAYMENT_METHODS[String(paymentChannel || '').toLowerCase()];
  if (!meta) {
    throw new Error('Please select a supported demo payment method.');
  }

  const { data, error } = await client.rpc('create_order_atomic', {
    p_address_id: validAddressId,
    p_payment_method: meta.method,
    p_idempotency_key: idempotencyKey,
    p_shipping_method_id: shippingMethodId ? parseValidUuid(shippingMethodId) : null,
    p_requested_currency: requestedCurrency,
    p_customer_note: String(customerNote || '').trim().slice(0, 500) || null,
    p_items: Array.isArray(items) && items.length > 0 ? items : null,
    p_payment_channel: meta.channel,
    p_is_demo: true,
  });

  if (error) {
    console.error('[AromaByte DemoPayment] create_order_atomic failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to create order.'));
  }

  return data;
}

/**
 * Initiate a server-tracked simulated online payment attempt (generates unique DEMO-* reference).
 */
export async function initiateDemoPayment({
  client,
  orderId,
  paymentChannel,
  idempotencyKey = generateIdempotencyKey('init'),
}) {
  if (!client) {
    throw new Error('Authenticated Supabase session is required.');
  }
  const validOrderId = parseValidUuid(orderId);
  if (!validOrderId) {
    throw new Error('Valid order identifier is required.');
  }

  const { data, error } = await client.rpc('demo_initiate_payment', {
    p_order_id: validOrderId,
    p_payment_channel: paymentChannel || null,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    console.error('[AromaByte DemoPayment] demo_initiate_payment failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to initiate simulated payment.'));
  }
  if (!isValidDemoTransactionRef(data?.transaction_ref)) {
    throw new Error('Server did not issue a valid DEMO transaction reference.');
  }
  return data;
}

/**
 * Complete an initiated simulated payment with succeeded, failed, or cancelled outcome.
 */
export async function completeDemoPayment({
  client,
  orderId,
  transactionRef,
  outcome,
  idempotencyKey = generateIdempotencyKey('done'),
  note = '',
}) {
  if (!client) {
    throw new Error('Authenticated Supabase session is required.');
  }
  assertNoSensitivePaymentFields({ note });

  const validOrderId = parseValidUuid(orderId);
  if (!validOrderId) {
    throw new Error('Valid order identifier is required.');
  }
  if (!isValidDemoTransactionRef(transactionRef)) {
    throw new Error('Invalid DEMO transaction reference.');
  }
  if (!['succeeded', 'failed', 'cancelled'].includes(outcome)) {
    throw new Error('Invalid simulated payment outcome.');
  }

  const { data, error } = await client.rpc('demo_complete_payment', {
    p_order_id: validOrderId,
    p_transaction_ref: transactionRef.trim(),
    p_outcome: outcome,
    p_idempotency_key: idempotencyKey,
    p_note: String(note || '').trim().slice(0, 200) || null,
  });

  if (error) {
    console.error('[AromaByte DemoPayment] demo_complete_payment failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to record simulated payment outcome.'));
  }
  return data;
}

export async function cancelCustomerOrder({ client, orderId, reason = '' }) {
  if (!client) {
    throw new Error('Authenticated Supabase session is required.');
  }
  const validOrderId = parseValidUuid(orderId);
  if (!validOrderId) {
    throw new Error('Valid order identifier is required.');
  }

  const { data, error } = await client.rpc('cancel_customer_order', {
    p_order_id: validOrderId,
    p_reason: String(reason || '').trim().slice(0, 200) || null,
  });

  if (error) {
    console.error('[AromaByte DemoPayment] cancel_customer_order failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to cancel order.'));
  }
  return data;
}

const ORDER_DETAIL_SELECT = `
  id, order_number, user_id, status, payment_method, payment_channel, payment_status, is_demo,
  currency, base_currency, base_subtotal_poisha, exchange_rate_bdt_per_usd,
  subtotal_minor, tax_rate_bps_snapshot, tax_minor, shipping_minor, discount_minor, total_minor,
  total_weight_grams, shipping_rate_snapshot, shipping_address_snapshot, customer_note,
  cancelled_at, cancel_reason, created_at, updated_at,
  order_items (
    id, product_id, product_title_snapshot, sku_snapshot, image_url_snapshot,
    currency, unit_price_minor, quantity, line_total_minor
  ),
  order_status_history (
    id, from_status, to_status, note, created_at
  ),
  shipments (
    id, courier_name, tracking_number, tracking_url, status, service_tier,
    estimated_min_days, estimated_max_days, shipped_at, delivered_at, notes
  ),
  payments (
    id, method, payment_channel, provider, provider_reference, status, is_demo,
    currency, amount_minor, refunded_minor, paid_at, collected_at, collection_note,
    provider_payload, created_at
  ),
  payment_transactions (
    id, transaction_ref, payment_method, payment_channel, event_type, status,
    currency, amount_minor, is_demo, simulation_notice, metadata, created_at
  )
`;

const ORDER_LEGACY_SELECT = `
  id, order_number, user_id, status, payment_method, payment_status,
  currency, base_currency, base_subtotal_poisha, exchange_rate_bdt_per_usd,
  subtotal_minor, tax_rate_bps_snapshot, tax_minor, shipping_minor, discount_minor, total_minor,
  total_weight_grams, shipping_rate_snapshot, shipping_address_snapshot, customer_note,
  cancelled_at, cancel_reason, created_at, updated_at,
  order_items (
    id, product_id, product_title_snapshot, sku_snapshot, image_url_snapshot,
    currency, unit_price_minor, quantity, line_total_minor
  ),
  order_status_history (
    id, from_status, to_status, note, created_at
  ),
  shipments (
    id, courier_name, tracking_number, tracking_url, status, service_tier,
    estimated_min_days, estimated_max_days, shipped_at, delivered_at, notes
  ),
  payments (
    id, method, provider, provider_reference, status,
    currency, amount_minor, refunded_minor, paid_at,
    provider_payload, created_at
  )
`;

function normalizeLegacyOrderShape(order) {
  const defaultChannel = order.payment_method === 'cod' ? 'cod' : 'visa';
  return {
    ...order,
    payment_channel: order.payment_channel || defaultChannel,
    is_demo: Boolean(order.is_demo),
    payments: (order.payments || []).map((p) => ({
      ...p,
      payment_channel: p.payment_channel || defaultChannel,
      is_demo: Boolean(p.is_demo),
    })),
    payment_transactions: order.payment_transactions || [],
    _migration012Pending: true,
  };
}

export async function fetchCustomerOrdersWithDetails({ client, userId }) {
  const validUserId = parseValidUuid(userId);
  if (!client || !validUserId) {
    return [];
  }

  const { data, error } = await client
    .from('orders')
    .select(ORDER_DETAIL_SELECT)
    .eq('user_id', validUserId)
    .order('created_at', { ascending: false });

  if (error && isMissingMigration012Error(error)) {
    const legacy = await client
      .from('orders')
      .select(ORDER_LEGACY_SELECT)
      .eq('user_id', validUserId)
      .order('created_at', { ascending: false });
    if (legacy.error) {
      throw new Error(legacy.error.message || 'Unable to load your orders.');
    }
    return sortOrderSubcollections((legacy.data || []).map(normalizeLegacyOrderShape));
  }

  if (error) {
    console.error('[AromaByte DemoPayment] fetchCustomerOrdersWithDetails failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to load your orders.'));
  }
  return sortOrderSubcollections(data || []);
}

export async function adminFetchOrdersForManagement({ client, limit = 50 }) {
  if (!client) {
    return [];
  }

  const { data, error } = await client
    .from('orders')
    .select(
      `
      ${ORDER_DETAIL_SELECT},
      profiles:user_id ( id, email, full_name, phone )
    `
    )
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error && isMissingMigration012Error(error)) {
    const legacy = await client
      .from('orders')
      .select(
        `
        ${ORDER_LEGACY_SELECT},
        profiles:user_id ( id, email, full_name, phone )
      `
      )
      .order('created_at', { ascending: false })
      .limit(limit);
    if (legacy.error) {
      throw new Error(legacy.error.message || 'Unable to load store orders for admin review.');
    }
    return sortOrderSubcollections((legacy.data || []).map(normalizeLegacyOrderShape));
  }

  if (error) {
    console.error('[AromaByte DemoPayment] adminFetchOrdersForManagement failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to load store orders for admin review.'));
  }
  return sortOrderSubcollections(data || []);
}

function sortOrderSubcollections(orders) {
  return orders.map((order) => ({
    ...order,
    order_status_history: [...(order.order_status_history || [])].sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at)
    ),
    payment_transactions: [...(order.payment_transactions || [])].sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at)
    ),
  }));
}

export async function adminAdvanceOrderStatus({ client, orderId, nextStatus, note = '' }) {
  const validOrderId = parseValidUuid(orderId);
  if (!client || !validOrderId) {
    throw new Error('Valid order identifier and admin session are required.');
  }
  const { data, error } = await client.rpc('admin_update_order_status', {
    p_order_id: validOrderId,
    p_new_status: nextStatus,
    p_note: String(note || '').trim().slice(0, 300) || null,
  });
  if (error) {
    console.error('[AromaByte DemoPayment] admin_update_order_status failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to update order status.'));
  }
  return data;
}

export async function adminSimulateCodCollection({ client, orderId, note = '' }) {
  const validOrderId = parseValidUuid(orderId);
  if (!client || !validOrderId) {
    throw new Error('Valid order identifier and admin session are required.');
  }
  const { data, error } = await client.rpc('admin_mark_cod_collected', {
    p_order_id: validOrderId,
    p_note: String(note || '').trim().slice(0, 300) || null,
  });
  if (error) {
    console.error('[AromaByte DemoPayment] admin_mark_cod_collected failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to mark simulated COD as collected.'));
  }
  return data;
}
