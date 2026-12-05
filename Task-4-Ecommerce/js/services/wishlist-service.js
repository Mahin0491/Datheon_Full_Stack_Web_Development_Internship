import { normalizeSupabaseProduct } from '../api.js';
import { parseValidUuid } from '../utils.js';

/**
 * Customer Wishlist persistence powered by Supabase `wishlists` + `wishlist_items`.
 */

async function resolveOrCreateDefaultWishlistId(client, userId) {
  const validUserId = parseValidUuid(userId);
  if (!client || !validUserId) {
    return null;
  }

  const { data: existing, error: fetchError } = await client
    .from('wishlists')
    .select('id')
    .eq('user_id', validUserId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (fetchError) {
    throw new Error(fetchError.message || 'Unable to access your wishlist.');
  }

  if (existing?.id) {
    return existing.id;
  }

  const { data: created, error: createError } = await client
    .from('wishlists')
    .insert({ user_id: validUserId, name: 'Default' })
    .select('id')
    .single();

  if (createError) {
    throw new Error(createError.message || 'Unable to initialize your wishlist.');
  }
  return created?.id || null;
}

/**
 * Fetch full saved wishlist items for the signed-in customer account.
 */
export async function fetchWishlistItems({ client, userId }) {
  const validUserId = parseValidUuid(userId);
  if (!client || !validUserId) {
    return [];
  }

  const { data, error } = await client
    .from('wishlist_items')
    .select(
      `
      id,
      product_id,
      created_at,
      wishlists!inner ( id, user_id ),
      products (
        id, legacy_fakestore_id, sku, slug, title, description,
        base_currency, base_price_poisha, compare_at_base_price_poisha, usd_override_cents,
        weight_grams, is_oversized, shipping_class,
        stock_qty, low_stock_threshold, rating_rate, rating_count,
        is_demo, is_active, created_at,
        categories ( id, name, slug, legacy_api_slug ),
        product_images ( image_url, alt_text, is_primary, display_order )
      )
    `
    )
    .eq('wishlists.user_id', validUserId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Unable to load saved wishlist items.');
  }

  const results = [];
  for (const row of data || []) {
    const product = normalizeSupabaseProduct(row.products);
    if (!product) continue;
    results.push({
      wishlistItemId: row.id,
      addedAt: row.created_at,
      product,
    });
  }
  return results;
}

/**
 * Fetch a Set of saved product UUIDs for quick card/detail heart state highlighting.
 */
export async function fetchWishlistProductIds({ client, userId }) {
  const items = await fetchWishlistItems({ client, userId });
  return new Set(items.map((entry) => String(entry.product.id)));
}

/**
 * Add or remove a product from the authenticated customer's wishlist.
 */
export async function toggleWishlistItem({ client, userId, productId }) {
  const validUserId = parseValidUuid(userId);
  const validProductId = parseValidUuid(String(productId ?? ''));
  if (!client || !validUserId) {
    throw new Error('Please sign in to save items to your wishlist.');
  }
  if (!validProductId) {
    throw new Error('Wishlist persistence is available for curated Supabase catalog products.');
  }

  const wishlistId = await resolveOrCreateDefaultWishlistId(client, validUserId);
  if (!wishlistId) {
    throw new Error('Unable to locate customer wishlist.');
  }

  const { data: existing, error: checkError } = await client
    .from('wishlist_items')
    .select('id')
    .eq('wishlist_id', wishlistId)
    .eq('product_id', validProductId)
    .maybeSingle();

  if (checkError) {
    throw new Error(checkError.message || 'Unable to verify wishlist item.');
  }

  if (existing?.id) {
    const { error: deleteError } = await client
      .from('wishlist_items')
      .delete()
      .eq('id', existing.id);
    if (deleteError) {
      throw new Error(deleteError.message || 'Unable to remove item from wishlist.');
    }
    return { saved: false, productId: validProductId };
  }

  const { error: insertError } = await client
    .from('wishlist_items')
    .insert({ wishlist_id: wishlistId, product_id: validProductId });

  if (insertError) {
    throw new Error(insertError.message || 'Unable to save item to wishlist.');
  }
  return { saved: true, productId: validProductId };
}

/**
 * Remove a wishlist item explicitly by row ID (Account dashboard remove action).
 */
export async function removeWishlistItemById({ client, wishlistItemId }) {
  const validItemId = parseValidUuid(wishlistItemId);
  if (!client || !validItemId) {
    throw new Error('Valid wishlist item identifier is required.');
  }

  const { error } = await client.from('wishlist_items').delete().eq('id', validItemId);
  if (error) {
    throw new Error(error.message || 'Unable to remove saved item.');
  }
  return { removed: true, wishlistItemId: validItemId };
}
