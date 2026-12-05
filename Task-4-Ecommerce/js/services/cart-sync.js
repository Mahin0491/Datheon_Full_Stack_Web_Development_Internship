import { normalizeSupabaseProduct } from '../api.js';
import { parseValidUuid } from '../utils.js';

/**
 * Authenticated Supabase PostgreSQL cart synchronization service.
 * Bridges guest localStorage carts into `public.cart_items` via `sync_guest_cart_items`
 * and keeps signed-in carts synchronized across devices.
 */

function toGuestSyncPayload(items) {
  const payload = [];
  for (const item of Array.isArray(items) ? items : []) {
    const productId = parseValidUuid(String(item?.id ?? ''));
    const qty = Number.isInteger(item?.qty) && item.qty > 0 ? Math.min(99, item.qty) : 0;
    if (productId && qty > 0) {
      payload.push({ product_id: productId, quantity: qty });
    }
  }
  return payload;
}

/**
 * Fetch authoritative `cart_items` joined with active product metadata for the signed-in user.
 */
export async function fetchDatabaseCart(client, userId) {
  const validUser = parseValidUuid(userId);
  if (!client || !validUser) {
    return [];
  }

  const { data, error } = await client
    .from('cart_items')
    .select(
      `
      product_id,
      quantity,
      products (
        id, legacy_fakestore_id, sku, slug, title, description,
        base_currency, base_price_poisha, usd_override_cents,
        weight_grams, is_oversized, shipping_class,
        stock_qty, low_stock_threshold, rating_rate, rating_count,
        is_demo, is_active,
        categories ( id, name, slug, legacy_api_slug ),
        product_images ( image_url, alt_text, is_primary, display_order )
      )
    `
    )
    .eq('user_id', validUser);

  if (error) {
    throw new Error(error.message || 'Failed to load saved cart items.');
  }

  const items = [];
  for (const row of data || []) {
    const product = normalizeSupabaseProduct(row.products);
    if (!product || !product.isActive || product.stockQty <= 0) {
      continue;
    }
    items.push({
      ...product,
      qty: Math.min(product.stockQty, Math.max(1, Number(row.quantity) || 1)),
    });
  }
  return items;
}

/**
 * Merge guest cart items into Supabase via transactional RPC `sync_guest_cart_items`,
 * then fetch the resulting authoritative database cart.
 */
export async function syncGuestCartWithDatabase({ client, userId, guestItems = [] }) {
  const validUser = parseValidUuid(userId);
  if (!client || !validUser) {
    return null;
  }

  const payload = toGuestSyncPayload(guestItems);
  if (payload.length > 0) {
    const { error } = await client.rpc('sync_guest_cart_items', {
      p_items: payload,
    });
    if (error) {
      throw new Error(error.message || 'Unable to merge guest cart with your account.');
    }
  }

  return fetchDatabaseCart(client, validUser);
}

/**
 * Persist a single cart item quantity mutation to PostgreSQL when authenticated.
 */
export async function syncCartItemMutation({ client, userId, productId, quantity }) {
  const validUser = parseValidUuid(userId);
  const validProduct = parseValidUuid(String(productId ?? ''));
  if (!client || !validUser || !validProduct) {
    return { synced: false };
  }

  if (!Number.isInteger(quantity) || quantity <= 0) {
    const { error } = await client
      .from('cart_items')
      .delete()
      .eq('user_id', validUser)
      .eq('product_id', validProduct);
    if (error) {
      throw new Error(error.message || 'Failed to remove item from saved cart.');
    }
    return { synced: true };
  }

  const clampedQty = Math.min(99, quantity);
  const { error } = await client.from('cart_items').upsert(
    {
      user_id: validUser,
      product_id: validProduct,
      quantity: clampedQty,
    },
    { onConflict: 'user_id,product_id' }
  );

  if (error) {
    throw new Error(error.message || 'Failed to update saved cart item.');
  }
  return { synced: true };
}

/**
 * Clear all persisted DB cart items for the signed-in user.
 */
export async function clearDatabaseCart({ client, userId }) {
  const validUser = parseValidUuid(userId);
  if (!client || !validUser) {
    return { synced: false };
  }

  const { error } = await client.from('cart_items').delete().eq('user_id', validUser);
  if (error) {
    throw new Error(error.message || 'Failed to clear saved cart.');
  }
  return { synced: true };
}
