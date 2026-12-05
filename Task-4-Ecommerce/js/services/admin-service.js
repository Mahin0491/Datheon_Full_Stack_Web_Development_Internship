import { formatMinorCurrency, parseValidUuid, sanitizeImageUrl } from '../utils.js';
import { formatCheckoutRpcError } from './demo-payment-service.js';

/**
 * Authorized Admin Operations Service.
 * All privileged mutations invoke SECURITY DEFINER RPCs or RLS admin policies;
 * client-side role checks enforce defense-in-depth UI gating while PostgreSQL
 * enforces authoritative authorization (`public.is_admin()`).
 */

export const ADMIN_ORDER_TRANSITIONS = Object.freeze({
  pending_payment: Object.freeze(['confirmed', 'cancelled']),
  confirmed: Object.freeze(['processing', 'packed', 'cancelled']),
  processing: Object.freeze(['packed', 'shipped', 'cancelled']),
  packed: Object.freeze(['shipped', 'cancelled']),
  shipped: Object.freeze(['out_for_delivery', 'delivered']),
  out_for_delivery: Object.freeze(['delivered']),
  delivered: Object.freeze(['return_requested', 'returned']),
  return_requested: Object.freeze(['returned', 'delivered']),
  returned: Object.freeze(['refunded']),
  cancelled: Object.freeze([]),
  refunded: Object.freeze([]),
});

export const SHIPMENT_STATUS_OPTIONS = Object.freeze([
  'label_created',
  'picked_up',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed_attempt',
  'returned',
]);

export const SHIPPING_CLASS_OPTIONS = Object.freeze([
  'standard',
  'fragile',
  'heavy',
  'oversized',
]);

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

/**
 * Verify client session snapshot represents an active admin account.
 */
export function assertAdminSession(sessionSnapshot) {
  if (!sessionSnapshot || sessionSnapshot.status !== 'authenticated' || !sessionSnapshot.user) {
    return {
      authorized: false,
      code: 'UNAUTHENTICATED',
      reason: 'Sign in with an authorized admin account to access Admin Dashboard.',
    };
  }
  if (sessionSnapshot.profile?.is_active === false) {
    return {
      authorized: false,
      code: 'INACTIVE_ACCOUNT',
      reason: 'Your account is currently deactivated.',
    };
  }
  if (sessionSnapshot.profile?.role !== 'admin') {
    return {
      authorized: false,
      code: 'FORBIDDEN_ROLE',
      reason: 'Access Denied: This area requires administrator privileges (`profiles.role = admin`).',
    };
  }
  return { authorized: true, code: 'OK', reason: '' };
}

export function getAllowedNextOrderStatuses(currentStatus) {
  return ADMIN_ORDER_TRANSITIONS[String(currentStatus || '').trim()] || [];
}

/**
 * Filter admin orders by search text, status, and payment channel.
 */
export function filterAdminOrders(orders = [], { query = '', status = 'all', channel = 'all' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const statusFilter = String(status || 'all').trim().toLowerCase();
  const channelFilter = String(channel || 'all').trim().toLowerCase();

  return (Array.isArray(orders) ? orders : []).filter((order) => {
    if (statusFilter !== 'all' && String(order.status || '').toLowerCase() !== statusFilter) {
      return false;
    }
    if (channelFilter !== 'all') {
      if (channelFilter === 'cod_uncollected') {
        if (!(order.payment_method === 'cod' && order.payment_status === 'unpaid')) return false;
      } else if (String(order.payment_channel || '').toLowerCase() !== channelFilter) {
        return false;
      }
    }
    if (!q) return true;
    const customerName = String(
      order.profiles?.full_name || order.shipping_address_snapshot?.recipient_name || ''
    ).toLowerCase();
    const customerEmail = String(order.profiles?.email || '').toLowerCase();
    const orderNumber = String(order.order_number || '').toLowerCase();
    const phone = String(order.shipping_address_snapshot?.phone || '').toLowerCase();
    return (
      orderNumber.includes(q) ||
      customerName.includes(q) ||
      customerEmail.includes(q) ||
      phone.includes(q)
    );
  });
}

/**
 * Compute authoritative simulation-labeled dashboard KPIs from real fetched records.
 */
export function computeAdminDashboardMetrics({ orders = [], products = [] } = {}) {
  const orderList = Array.isArray(orders) ? orders : [];
  const productList = Array.isArray(products) ? products : [];

  let pendingOrders = 0;
  let confirmedOrders = 0;
  let processingOrders = 0;
  let shippedOrders = 0;
  let deliveredOrders = 0;
  let cancelledOrders = 0;
  let uncollectedCodOrders = 0;

  const collectedDemoValueMinor = { BDT: 0, USD: 0 };
  const totalNonCancelledDemoValueMinor = { BDT: 0, USD: 0 };

  for (const order of orderList) {
    const st = String(order?.status || '');
    const cur = order?.currency === 'USD' ? 'USD' : 'BDT';
    const totalMinor = Number.isInteger(order?.total_minor) ? order.total_minor : 0;

    if (st === 'pending_payment') pendingOrders += 1;
    else if (st === 'confirmed') confirmedOrders += 1;
    else if (st === 'processing' || st === 'packed') processingOrders += 1;
    else if (st === 'shipped' || st === 'out_for_delivery') shippedOrders += 1;
    else if (st === 'delivered') deliveredOrders += 1;
    else if (st === 'cancelled' || st === 'returned' || st === 'refunded') cancelledOrders += 1;

    if (order?.payment_method === 'cod' && order?.payment_status === 'unpaid' && st !== 'cancelled') {
      uncollectedCodOrders += 1;
    }

    if (st !== 'cancelled' && st !== 'refunded') {
      totalNonCancelledDemoValueMinor[cur] += totalMinor;
      if (order?.payment_status === 'paid') {
        collectedDemoValueMinor[cur] += totalMinor;
      }
    }
  }

  let activeProducts = 0;
  let lowStockProducts = 0;
  let outOfStockProducts = 0;

  for (const prod of productList) {
    if (prod?.is_active !== false) activeProducts += 1;
    const stock = Number.isInteger(prod?.stock_qty) ? prod.stock_qty : 0;
    const threshold = Number.isInteger(prod?.low_stock_threshold) ? prod.low_stock_threshold : 5;
    if (stock <= 0) outOfStockProducts += 1;
    else if (stock <= threshold) lowStockProducts += 1;
  }

  return {
    totalOrders: orderList.length,
    pendingOrders,
    confirmedOrders,
    processingOrders,
    shippedOrders,
    deliveredOrders,
    cancelledOrders,
    uncollectedCodOrders,
    collectedDemoValueMinor,
    totalNonCancelledDemoValueMinor,
    totalProducts: productList.length,
    activeProducts,
    lowStockProducts,
    outOfStockProducts,
  };
}

export async function adminAssignShipment({
  client,
  orderId,
  courierName,
  trackingNumber,
  trackingUrl = '',
  status = 'label_created',
  notes = '',
}) {
  const validOrderId = parseValidUuid(orderId);
  if (!client || !validOrderId) {
    throw new Error('Valid order identifier and admin session are required.');
  }
  const { data, error } = await client.rpc('admin_assign_shipment', {
    p_order_id: validOrderId,
    p_courier_name: String(courierName || '').trim(),
    p_tracking_number: String(trackingNumber || '').trim(),
    p_tracking_url: String(trackingUrl || '').trim() || null,
    p_status: status || 'label_created',
    p_notes: String(notes || '').trim() || null,
  });
  if (error) {
    console.error('[AromaByte Admin] admin_assign_shipment failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to assign courier tracking.'));
  }
  return data;
}

export async function adminAdjustProductStock({ client, productId, delta, reason }) {
  const validProductId = parseValidUuid(productId);
  const parsedDelta = Number(delta);
  if (!client || !validProductId || !Number.isInteger(parsedDelta) || parsedDelta === 0) {
    throw new Error('Valid product and non-zero integer stock delta are required.');
  }
  const { data, error } = await client.rpc('admin_adjust_stock', {
    p_product_id: validProductId,
    p_delta: parsedDelta,
    p_reason: String(reason || '').trim(),
  });
  if (error) {
    console.error('[AromaByte Admin] admin_adjust_stock failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to adjust product inventory.'));
  }
  return data;
}

export async function adminRecordOrderRefund({ client, orderId, refundMinor, reason }) {
  const validOrderId = parseValidUuid(orderId);
  const amountMinor = Number(refundMinor);
  if (!client || !validOrderId || !Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Positive integer refund minor amount is required.');
  }
  const { data, error } = await client.rpc('admin_record_refund', {
    p_order_id: validOrderId,
    p_refund_minor: amountMinor,
    p_reason: String(reason || '').trim(),
  });
  if (error) {
    console.error('[AromaByte Admin] admin_record_refund failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to record refund.'));
  }
  return data;
}

export async function adminFetchCatalogOverview({ client }) {
  if (!client) return { categories: [], products: [] };
  const [catRes, prodRes] = await Promise.all([
    client
      .from('categories')
      .select('id, name, slug, legacy_api_slug, display_order, is_active, created_at')
      .order('display_order', { ascending: true }),
    client
      .from('products')
      .select(
        `
        id, sku, slug, title, description, category_id,
        base_currency, base_price_poisha, compare_at_base_price_poisha, usd_override_cents,
        weight_grams, is_oversized, shipping_class,
        stock_qty, low_stock_threshold, rating_rate, rating_count,
        is_demo, is_active, created_at,
        categories ( id, name, slug ),
        product_images ( id, image_url, alt_text, is_primary, display_order )
      `
      )
      .order('created_at', { ascending: false }),
  ]);

  if (catRes.error) throw new Error(catRes.error.message || 'Unable to load categories.');
  if (prodRes.error) throw new Error(prodRes.error.message || 'Unable to load products.');

  return {
    categories: catRes.data || [],
    products: prodRes.data || [],
  };
}

export function validateAdminProductInput(input) {
  const sku = String(input?.sku || '').trim();
  const title = String(input?.title || '').trim();
  const slug = String(input?.slug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  const categoryId = parseValidUuid(input?.categoryId);
  const basePricePoisha = Number(input?.basePricePoisha);
  const compareAtPoisha =
    input?.compareAtBasePricePoisha === null ||
    input?.compareAtBasePricePoisha === undefined ||
    input?.compareAtBasePricePoisha === ''
      ? null
      : Number(input.compareAtBasePricePoisha);
  const usdOverrideCents =
    input?.usdOverrideCents === null ||
    input?.usdOverrideCents === undefined ||
    input?.usdOverrideCents === ''
      ? null
      : Number(input.usdOverrideCents);
  const weightGrams = Number(input?.weightGrams ?? 500);
  const stockQty = Number(input?.stockQty ?? 0);
  const lowStockThreshold = Number(input?.lowStockThreshold ?? 5);
  const shippingClass = SHIPPING_CLASS_OPTIONS.includes(input?.shippingClass)
    ? input.shippingClass
    : 'standard';

  if (sku.length < 2 || sku.length > 64) {
    return { valid: false, error: 'SKU must be between 2 and 64 characters.' };
  }
  if (title.length < 2 || title.length > 220) {
    return { valid: false, error: 'Product title must be 2–220 characters.' };
  }
  if (slug.length < 2) {
    return { valid: false, error: 'Valid URL slug is required.' };
  }
  if (!categoryId) {
    return { valid: false, error: 'Please select a valid product category.' };
  }
  if (!Number.isInteger(basePricePoisha) || basePricePoisha < 0) {
    return { valid: false, error: 'Base price (BDT poisha) must be a non-negative integer.' };
  }
  if (
    compareAtPoisha !== null &&
    (!Number.isInteger(compareAtPoisha) || compareAtPoisha < basePricePoisha)
  ) {
    return {
      valid: false,
      error: 'Compare-at price (poisha) must be blank or greater than/equal to base price.',
    };
  }
  if (usdOverrideCents !== null && (!Number.isInteger(usdOverrideCents) || usdOverrideCents < 0)) {
    return { valid: false, error: 'USD override cents must be blank or a non-negative integer.' };
  }
  if (!Number.isInteger(weightGrams) || weightGrams <= 0) {
    return { valid: false, error: 'Weight (grams) must be a positive integer.' };
  }
  if (!Number.isInteger(stockQty) || stockQty < 0) {
    return { valid: false, error: 'Stock quantity must be a non-negative integer.' };
  }
  if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0) {
    return { valid: false, error: 'Low stock threshold must be 0 or higher.' };
  }

  const rawImg = String(input?.imageUrl || '').trim();
  if (rawImg && !/^(https?:\/\/|\.\/assets\/)/.test(rawImg)) {
    return {
      valid: false,
      error: 'Image URL must start with https://, http://, or ./assets/.',
    };
  }

  return {
    valid: true,
    error: '',
    value: {
      sku,
      title,
      slug,
      description: String(input?.description || '').trim().slice(0, 1500),
      category_id: categoryId,
      base_currency: 'BDT',
      base_price_poisha: basePricePoisha,
      compare_at_base_price_poisha: compareAtPoisha,
      usd_override_cents: usdOverrideCents,
      weight_grams: weightGrams,
      is_oversized: Boolean(input?.isOversized) || shippingClass === 'oversized',
      shipping_class: shippingClass,
      stock_qty: stockQty,
      low_stock_threshold: lowStockThreshold,
      is_demo: input?.isDemo !== false,
      is_active: input?.isActive !== false,
    },
    imageUrl: rawImg ? sanitizeImageUrl(rawImg) : '',
  };
}

export async function adminUpsertProduct({ client, productId = null, input }) {
  if (!client) throw new Error('Admin Supabase session is required.');
  const checked = validateAdminProductInput(input);
  if (!checked.valid) {
    throw new Error(checked.error);
  }

  const validId = productId ? parseValidUuid(productId) : null;
  let savedProduct = null;

  if (validId) {
    const { data, error } = await client
      .from('products')
      .update(checked.value)
      .eq('id', validId)
      .select('id, sku, slug, title')
      .single();
    if (error) throw new Error(error.message || 'Unable to update product.');
    savedProduct = data;
  } else {
    const { data, error } = await client
      .from('products')
      .insert(checked.value)
      .select('id, sku, slug, title')
      .single();
    if (error) throw new Error(error.message || 'Unable to create product.');
    savedProduct = data;
  }

  if (savedProduct?.id && checked.imageUrl) {
    const { data: existingPrimary } = await client
      .from('product_images')
      .select('id')
      .eq('product_id', savedProduct.id)
      .eq('is_primary', true)
      .limit(1)
      .maybeSingle();

    if (existingPrimary?.id) {
      const { error: imgUpdErr } = await client
        .from('product_images')
        .update({ image_url: checked.imageUrl, alt_text: savedProduct.title })
        .eq('id', existingPrimary.id);
      if (imgUpdErr) throw new Error(imgUpdErr.message || 'Product saved, but failed updating image URL.');
    } else {
      const { error: imgInsErr } = await client.from('product_images').insert({
        product_id: savedProduct.id,
        image_url: checked.imageUrl,
        alt_text: savedProduct.title,
        is_primary: true,
        display_order: 0,
      });
      if (imgInsErr) throw new Error(imgInsErr.message || 'Product saved, but failed saving image URL.');
    }
  }

  return savedProduct;
}

export async function adminUploadProductImage({ client, productId, file, altText = '' }) {
  const validProductId = parseValidUuid(productId);
  if (!client || !validProductId || !file) {
    throw new Error('Product ID and valid image file are required.');
  }
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type)) {
    throw new Error('Only JPEG, PNG, and WebP images are permitted in product-images storage.');
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error('Image file exceeds maximum 5 MB bucket limit.');
  }

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const objectPath = `products/${validProductId}/${Date.now()}.${ext}`;

  const { error: uploadError } = await client.storage
    .from('product-images')
    .upload(objectPath, file, { contentType: file.type, upsert: true });

  if (uploadError) {
    throw new Error(uploadError.message || 'Failed to upload image to product-images bucket.');
  }

  const { data: urlData } = client.storage.from('product-images').getPublicUrl(objectPath);
  const publicUrl = urlData?.publicUrl;
  if (!publicUrl || !/^https?:\/\//.test(publicUrl)) {
    throw new Error('Storage did not return a valid public HTTPS image URL.');
  }

  const { data: existingPrimary } = await client
    .from('product_images')
    .select('id')
    .eq('product_id', validProductId)
    .eq('is_primary', true)
    .limit(1)
    .maybeSingle();

  if (existingPrimary?.id) {
    const { error: imgUpdateErr } = await client
      .from('product_images')
      .update({ image_url: publicUrl, storage_path: objectPath, alt_text: altText || 'Product image' })
      .eq('id', existingPrimary.id);
    if (imgUpdateErr) {
      throw new Error(imgUpdateErr.message || 'Image uploaded, but failed to update product image record.');
    }
  } else {
    const { error: imgInsertErr } = await client.from('product_images').insert({
      product_id: validProductId,
      image_url: publicUrl,
      storage_path: objectPath,
      alt_text: altText || 'Product image',
      is_primary: true,
      display_order: 0,
    });
    if (imgInsertErr) {
      throw new Error(imgInsertErr.message || 'Image uploaded, but failed to attach product image record.');
    }
  }

  return publicUrl;
}

export async function adminUpsertCategory({
  client,
  categoryId = null,
  name,
  slug,
  displayOrder = 10,
  isActive = true,
}) {
  if (!client) throw new Error('Admin session required.');
  const cleanName = String(name || '').trim();
  const cleanSlug = String(slug || cleanName)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  if (cleanName.length < 2 || cleanSlug.length < 2) {
    throw new Error('Category name and slug must be at least 2 characters.');
  }

  const payload = {
    name: cleanName,
    slug: cleanSlug,
    legacy_api_slug: cleanSlug,
    display_order: Number.isInteger(Number(displayOrder)) ? Number(displayOrder) : 10,
    is_active: Boolean(isActive),
  };

  if (categoryId && parseValidUuid(categoryId)) {
    const { data, error } = await client
      .from('categories')
      .update(payload)
      .eq('id', categoryId)
      .select('id, name, slug')
      .single();
    if (error) throw new Error(error.message || 'Unable to update category.');
    return data;
  }

  const { data, error } = await client
    .from('categories')
    .insert(payload)
    .select('id, name, slug')
    .single();
  if (error) throw new Error(error.message || 'Unable to create category.');
  return data;
}

export async function adminSetProductActive({ client, productId, isActive }) {
  const validId = parseValidUuid(productId);
  if (!client || !validId) {
    throw new Error('Valid product identifier and admin session are required.');
  }
  const { data, error } = await client
    .from('products')
    .update({ is_active: Boolean(isActive) })
    .eq('id', validId)
    .select('id, sku, title, is_active')
    .single();
  if (error) {
    throw new Error(error.message || 'Unable to update product availability.');
  }
  return data;
}

export async function adminFetchCustomers({ client, limit = 100 }) {
  if (!client) return [];
  const { data, error } = await client
    .from('profiles')
    .select('id, email, full_name, phone, role, is_active, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message || 'Unable to load customer directory.');
  }
  return data || [];
}

/**
 * Format a `public.shipping_rates` row with authoritative field names and exact gram step units.
 */
export function formatAdminShippingRateSummary(rate, { zones = [], methods = [] } = {}) {
  const currency = String(rate?.currency || 'BDT').toUpperCase() === 'USD' ? 'USD' : 'BDT';
  const zone = (Array.isArray(zones) ? zones : []).find((z) => z?.id && z.id === rate?.zone_id);
  const method = (Array.isArray(methods) ? methods : []).find((m) => m?.id && m.id === rate?.method_id);
  const labelPrefix =
    zone || method
      ? `${zone?.name || zone?.code || 'Zone'} · ${method?.name || 'Method'}`
      : 'Rate';

  const baseRate = Number.isInteger(rate?.base_rate_minor) ? rate.base_rate_minor : 0;
  const handlingFee = Number.isInteger(rate?.handling_fee_minor) ? rate.handling_fee_minor : 0;
  const includedGrams = Number.isInteger(rate?.included_weight_grams)
    ? rate.included_weight_grams
    : 500;
  const stepGrams =
    Number.isInteger(rate?.weight_step_grams) && rate.weight_step_grams > 0
      ? rate.weight_step_grams
      : 500;
  const perStepRate = Number.isInteger(rate?.per_step_rate_minor) ? rate.per_step_rate_minor : 0;
  const pricingModel = String(rate?.pricing_model || 'weight_tiered');

  let summary = `${labelPrefix}: Base ${formatMinorCurrency(baseRate, currency)}`;
  if (handlingFee > 0) {
    summary += ` + ${formatMinorCurrency(handlingFee, currency)} handling`;
  }

  if (pricingModel === 'flat') {
    summary += ' (Flat rate)';
  } else {
    summary += ` (up to ${includedGrams}g) + ${formatMinorCurrency(perStepRate, currency)} per ${stepGrams}g step`;
  }

  if (Number.isInteger(rate?.oversized_surcharge_minor) && rate.oversized_surcharge_minor > 0) {
    summary += ` · Oversized +${formatMinorCurrency(rate.oversized_surcharge_minor, currency)}`;
  }
  if (Number.isInteger(rate?.free_shipping_threshold_minor)) {
    summary += ` · Free ≥ ${formatMinorCurrency(rate.free_shipping_threshold_minor, currency)}`;
  }
  if (Number.isInteger(rate?.estimated_min_days) && Number.isInteger(rate?.estimated_max_days)) {
    summary += ` · ${rate.estimated_min_days}–${rate.estimated_max_days}d`;
  }
  if (rate?.is_active === false) {
    summary += ' · Inactive';
  }

  return summary;
}

export async function adminFetchStoreSettings({ client }) {
  if (!client) return null;
  const [settingsRes, zonesRes, methodsRes, ratesRes, shipRatesRes] = await Promise.all([
    client
      .from('store_settings')
      .select('*')
      .eq('key', 'default')
      .limit(1)
      .maybeSingle(),
    client.from('shipping_zones').select('*').order('code', { ascending: true }),
    client.from('shipping_methods').select('*').order('display_order', { ascending: true }),
    client.from('currency_rates').select('*').order('target_currency', { ascending: true }),
    client.from('shipping_rates').select('*').order('base_rate_minor', { ascending: true }),
  ]);

  if (settingsRes?.error) {
    throw new Error(settingsRes.error.message || 'Unable to load store settings.');
  }
  const subError =
    zonesRes?.error || methodsRes?.error || ratesRes?.error || shipRatesRes?.error;
  if (subError) {
    throw new Error(subError.message || 'Unable to load shipping and currency rules.');
  }

  return {
    settings: settingsRes.data || null,
    zones: zonesRes.data || [],
    methods: methodsRes.data || [],
    currencyRates: ratesRes.data || [],
    shippingRates: shipRatesRes.data || [],
  };
}

/**
 * Update ONLY `cod_enabled` and `demo_payments_enabled`.
 * Real online gateway processing (`online_payment_enabled`) stays permanently disabled.
 */
export async function adminUpdateDemoPaymentSettings({
  client,
  codEnabled,
  demoPaymentsEnabled,
}) {
  if (!client) throw new Error('Admin session required.');
  const { data, error } = await client
    .from('store_settings')
    .update({
      cod_enabled: Boolean(codEnabled),
      demo_payments_enabled: Boolean(demoPaymentsEnabled),
    })
    .eq('key', 'default')
    .select('*')
    .single();

  if (error) {
    console.error('[AromaByte Admin] store_settings update failed:', error);
    throw new Error(formatCheckoutRpcError(error, 'Unable to update store settings.'));
  }
  return data;
}
