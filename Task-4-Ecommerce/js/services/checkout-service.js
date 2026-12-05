import {
  convertBasePoishaToMinor,
  convertUsdCentsToBdtPoisha,
  DEFAULT_PRICING_RULES,
} from './currency-service.js';
import { parseValidUuid } from '../utils.js';

export const SHIPPING_COUNTRIES = Object.freeze([
  Object.freeze({ code: 'BD', name: 'Bangladesh' }),
  Object.freeze({ code: 'US', name: 'United States' }),
  Object.freeze({ code: 'GB', name: 'United Kingdom' }),
  Object.freeze({ code: 'CA', name: 'Canada' }),
  Object.freeze({ code: 'AU', name: 'Australia' }),
  Object.freeze({ code: 'AE', name: 'United Arab Emirates' }),
  Object.freeze({ code: 'SG', name: 'Singapore' }),
  Object.freeze({ code: 'MY', name: 'Malaysia' }),
  Object.freeze({ code: 'IN', name: 'India' }),
  Object.freeze({ code: 'DE', name: 'Germany' }),
]);

export function resolveOrderCurrencyForCountry(countryCode, internationalCurrency = 'USD') {
  const code = String(countryCode || 'BD').trim().toUpperCase();
  return code === 'BD' ? 'BDT' : internationalCurrency || 'USD';
}

export function validateShippingAddressInput(input) {
  const label = String(input?.label || 'Home').trim().slice(0, 50) || 'Home';
  const recipientName = String(input?.recipientName || '').trim();
  const phone = String(input?.phone || '').trim();
  const line1 = String(input?.line1 || '').trim();
  const line2 = String(input?.line2 || '').trim();
  const area = String(input?.area || '').trim();
  const city = String(input?.city || '').trim();
  const postalCode = String(input?.postalCode || '').trim();
  const countryCode = String(input?.countryCode || 'BD').trim().toUpperCase();

  if (recipientName.length < 2 || recipientName.length > 120) {
    return { valid: false, error: 'Recipient full name must be 2–120 characters.' };
  }
  if (phone.length < 6 || phone.length > 30) {
    return { valid: false, error: 'Contact phone number must be 6–30 characters.' };
  }
  if (line1.length < 3 || line1.length > 240) {
    return { valid: false, error: 'Street address line must be 3–240 characters.' };
  }
  if (city.length < 2 || city.length > 80) {
    return { valid: false, error: 'City name must be 2–80 characters.' };
  }
  if (postalCode.length < 2 || postalCode.length > 20) {
    return { valid: false, error: 'Postal code must be 2–20 characters.' };
  }
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    return { valid: false, error: 'Please select a valid 2-letter destination country.' };
  }

  return {
    valid: true,
    error: '',
    value: {
      label,
      recipient_name: recipientName,
      phone,
      line1,
      line2,
      area,
      city,
      postal_code: postalCode,
      country_code: countryCode,
    },
  };
}

export async function fetchCustomerAddresses({ client, userId }) {
  const validUserId = parseValidUuid(userId);
  if (!client || !validUserId) {
    return [];
  }

  const { data, error } = await client
    .from('addresses')
    .select(
      'id, label, recipient_name, phone, line1, line2, area, city, postal_code, country_code, is_default, created_at'
    )
    .eq('user_id', validUserId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Unable to load saved addresses.');
  }
  return data || [];
}

export async function saveCustomerAddress({ client, userId, input, isDefault = true }) {
  const validUserId = parseValidUuid(userId);
  if (!client || !validUserId) {
    throw new Error('Please sign in to save a shipping address.');
  }

  const checked = validateShippingAddressInput(input);
  if (!checked.valid) {
    throw new Error(checked.error);
  }

  if (isDefault) {
    await client
      .from('addresses')
      .update({ is_default: false })
      .eq('user_id', validUserId)
      .eq('is_default', true);
  }

  const { data, error } = await client
    .from('addresses')
    .insert({
      user_id: validUserId,
      ...checked.value,
      is_default: Boolean(isDefault),
    })
    .select(
      'id, label, recipient_name, phone, line1, line2, area, city, postal_code, country_code, is_default, created_at'
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Unable to save shipping address.');
  }
  return data;
}

export async function updateCustomerAddress({ client, userId, addressId, input, isDefault = false }) {
  const validUserId = parseValidUuid(userId);
  const validAddressId = parseValidUuid(addressId);
  if (!client || !validUserId || !validAddressId) {
    throw new Error('Valid address and customer session are required.');
  }

  const checked = validateShippingAddressInput(input);
  if (!checked.valid) {
    throw new Error(checked.error);
  }

  if (isDefault) {
    await client
      .from('addresses')
      .update({ is_default: false })
      .eq('user_id', validUserId)
      .eq('is_default', true)
      .neq('id', validAddressId);
  }

  const { data, error } = await client
    .from('addresses')
    .update({
      ...checked.value,
      is_default: Boolean(isDefault),
    })
    .eq('id', validAddressId)
    .eq('user_id', validUserId)
    .select(
      'id, label, recipient_name, phone, line1, line2, area, city, postal_code, country_code, is_default, created_at'
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Unable to update shipping address.');
  }
  return data;
}

export async function deleteCustomerAddress({ client, userId, addressId }) {
  const validUserId = parseValidUuid(userId);
  const validAddressId = parseValidUuid(addressId);
  if (!client || !validUserId || !validAddressId) {
    throw new Error('Valid address and customer session are required.');
  }

  const { error } = await client
    .from('addresses')
    .delete()
    .eq('id', validAddressId)
    .eq('user_id', validUserId);

  if (error) {
    throw new Error(error.message || 'Unable to delete shipping address.');
  }
  return { deleted: true, addressId: validAddressId };
}

/**
 * Inspect cart items against authoritative product stock & active status.
 */
export function findCartStockIssues(cartItems = [], catalogProducts = null) {
  const issues = [];
  const productMap = Array.isArray(catalogProducts)
    ? new Map(catalogProducts.map((p) => [String(p.id), p]))
    : null;

  for (const item of Array.isArray(cartItems) ? cartItems : []) {
    const product = productMap ? productMap.get(String(item?.id)) : null;
    const stockQty = Number.isInteger(product?.stockQty)
      ? product.stockQty
      : Number.isInteger(item?.stockQty)
        ? item.stockQty
        : null;
    const isActive = product ? product.isActive !== false : item?.isActive !== false;
    const qty = Number(item?.qty || 0);

    if (!isActive) {
      issues.push({
        productId: item.id,
        title: item.title,
        reason: 'unavailable',
        message: `"${item.title}" is currently unavailable.`,
      });
    } else if (stockQty !== null && stockQty <= 0) {
      issues.push({
        productId: item.id,
        title: item.title,
        reason: 'out_of_stock',
        message: `"${item.title}" is out of stock.`,
      });
    } else if (stockQty !== null && qty > stockQty) {
      issues.push({
        productId: item.id,
        title: item.title,
        reason: 'exceeds_stock',
        requestedQty: qty,
        availableQty: stockQty,
        message: `"${item.title}" requested quantity (${qty}) exceeds available stock (${stockQty}).`,
      });
    }
  }
  return issues;
}

export async function fetchActiveShippingMethods({ client, countryCode = 'BD' }) {
  if (!client) {
    return [];
  }
  const targetScope = String(countryCode || 'BD').toUpperCase() === 'BD' ? 'domestic' : 'international';
  const { data, error } = await client
    .from('shipping_methods')
    .select('id, code, name, scope, service_tier, transport_mode, supports_cod, display_order, description')
    .eq('is_active', true)
    .eq('scope', targetScope)
    .order('display_order', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Unable to load shipping methods.');
  }
  return data || [];
}

export function summarizeCartForServerQuote(cartItems, currency, pricingRules = DEFAULT_PRICING_RULES) {
  let subtotalMinor = 0;
  let totalWeightGrams = 0;
  let hasOversized = false;
  let itemCount = 0;
  const orderItemsPayload = [];

  for (const item of Array.isArray(cartItems) ? cartItems : []) {
    const validId = parseValidUuid(String(item?.id ?? ''));
    const qty = Number.isInteger(item?.qty) && item.qty > 0 ? Math.min(99, item.qty) : 0;
    if (qty <= 0) continue;

    const basePoisha = Number.isInteger(item.basePricePoisha)
      ? item.basePricePoisha
      : convertUsdCentsToBdtPoisha(item.priceCents ?? 0, pricingRules.bdtPerUsd);
    const unitMinor = convertBasePoishaToMinor(
      basePoisha,
      currency,
      pricingRules.bdtPerUsd,
      item.usdOverrideCents ?? null
    );

    subtotalMinor += unitMinor * qty;
    totalWeightGrams += (Number(item.weightGrams) > 0 ? Number(item.weightGrams) : 500) * qty;
    hasOversized = hasOversized || Boolean(item.isOversized);
    itemCount += qty;
    if (validId) {
      orderItemsPayload.push({ product_id: validId, quantity: qty });
    }
  }

  return {
    subtotalMinor,
    totalWeightGrams: Math.max(1, totalWeightGrams),
    hasOversized,
    itemCount,
    orderItemsPayload,
  };
}

export async function fetchServerOrderPricingQuote({
  client,
  subtotalMinor,
  currency,
  countryCode,
  city,
  shippingMethodId = null,
  totalWeightGrams = 500,
  hasOversized = false,
}) {
  if (!client) {
    throw new Error('Supabase client is unavailable for pricing calculation.');
  }
  const { data, error } = await client.rpc('calculate_order_pricing', {
    p_subtotal_minor: subtotalMinor,
    p_currency: currency,
    p_country_code: String(countryCode || 'BD').toUpperCase(),
    p_city: String(city || '').trim() || null,
    p_shipping_method_id: shippingMethodId ? parseValidUuid(shippingMethodId) : null,
    p_total_weight_grams: totalWeightGrams,
    p_has_oversized: Boolean(hasOversized),
  });

  if (error) {
    throw new Error(error.message || 'Unable to compute shipping and order quote.');
  }
  return data;
}
