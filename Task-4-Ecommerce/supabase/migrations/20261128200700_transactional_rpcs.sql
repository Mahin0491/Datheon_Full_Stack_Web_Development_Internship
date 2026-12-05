-- ============================================================================
-- AromaByte Migration 007: Transaction-Safe Order, Inventory & Payment RPCs
-- ============================================================================

-- Deterministic collision-free order number (AB-YYYYMMDD-000001)
CREATE OR REPLACE FUNCTION public.generate_order_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq bigint;
BEGIN
  v_seq := nextval('public.order_number_seq');
  RETURN 'AB-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0');
END;
$$;

-- Server-authoritative BDT pricing calculator reading live store_settings
CREATE OR REPLACE FUNCTION public.calculate_order_pricing(p_subtotal_poisha integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.store_settings%ROWTYPE;
  v_subtotal integer := GREATEST(0, coalesce(p_subtotal_poisha, 0));
  v_tax integer := 0;
  v_shipping integer := 0;
  v_total integer := 0;
BEGIN
  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE key = 'default'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store pricing configuration missing.';
  END IF;

  v_tax := round((v_subtotal::numeric * v_settings.tax_rate_bps::numeric) / 10000.0)::integer;
  IF v_subtotal = 0 OR v_subtotal >= v_settings.free_shipping_threshold_poisha THEN
    v_shipping := 0;
  ELSE
    v_shipping := v_settings.flat_shipping_poisha;
  END IF;

  v_total := v_subtotal + v_tax + v_shipping;

  RETURN jsonb_build_object(
    'currency', v_settings.currency,
    'currency_symbol', v_settings.currency_symbol,
    'subtotal_poisha', v_subtotal,
    'tax_rate_bps', v_settings.tax_rate_bps,
    'tax_poisha', v_tax,
    'shipping_poisha', v_shipping,
    'free_shipping_threshold_poisha', v_settings.free_shipping_threshold_poisha,
    'total_poisha', v_total
  );
END;
$$;

-- Sync guest localStorage items safely into authenticated DB cart_items
CREATE OR REPLACE FUNCTION public.sync_guest_cart_items(p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_entry jsonb;
  v_product_id uuid;
  v_qty integer;
  v_stock integer;
  v_merged_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Cart payload must be a JSON array.';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    BEGIN
      v_product_id := (v_entry ->> 'product_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      CONTINUE;
    END;

    v_qty := coalesce((v_entry ->> 'quantity')::integer, 0);
    IF v_qty <= 0 THEN
      CONTINUE;
    END IF;
    v_qty := LEAST(99, v_qty);

    SELECT stock_qty INTO v_stock
    FROM public.products
    WHERE id = v_product_id AND is_active = true;

    IF NOT FOUND OR v_stock <= 0 THEN
      CONTINUE;
    END IF;

    INSERT INTO public.cart_items (user_id, product_id, quantity)
    VALUES (v_user_id, v_product_id, LEAST(v_qty, v_stock))
    ON CONFLICT (user_id, product_id)
    DO UPDATE SET
      quantity = LEAST(99, v_stock, public.cart_items.quantity + EXCLUDED.quantity),
      updated_at = now();

    v_merged_count := v_merged_count + 1;
  END LOOP;

  RETURN jsonb_build_object('synced_items', v_merged_count);
END;
$$;

-- Transaction-safe order creation with deterministic product row locking & stock reservation
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_address_id uuid,
  p_payment_method public.payment_method,
  p_idempotency_key text,
  p_customer_note text DEFAULT NULL,
  p_items jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_settings public.store_settings%ROWTYPE;
  v_address public.addresses%ROWTYPE;
  v_existing_order public.orders%ROWTYPE;
  v_pricing jsonb;
  v_order_id uuid;
  v_order_number text;
  v_payment_id uuid;
  v_initial_order_status public.order_status;
  v_initial_payment_status public.payment_status;
  v_payment_provider text;
  v_subtotal_poisha integer := 0;
  v_line record;
  v_item_count integer := 0;
  v_locked_count integer := 0;
  v_effective_items jsonb;
  v_elem jsonb;
  v_pid uuid;
  v_qty integer;
  v_address_snapshot jsonb;
  v_primary_img text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to place an order.';
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'A valid idempotency_key (minimum 8 characters) is required.';
  END IF;

  -- Idempotency replay check for same user + key
  SELECT * INTO v_existing_order
  FROM public.orders
  WHERE user_id = v_user_id
    AND idempotency_key = trim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'order_id', v_existing_order.id,
      'order_number', v_existing_order.order_number,
      'status', v_existing_order.status,
      'payment_method', v_existing_order.payment_method,
      'payment_status', v_existing_order.payment_status,
      'currency', v_existing_order.currency,
      'total_poisha', v_existing_order.total_poisha
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE key = 'default'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store configuration not found.';
  END IF;

  IF p_payment_method = 'cod' AND NOT v_settings.cod_enabled THEN
    RAISE EXCEPTION 'Cash on Delivery is currently unavailable.';
  END IF;

  IF p_payment_method = 'online' AND NOT v_settings.online_payment_enabled THEN
    RAISE EXCEPTION 'Online payment gateway is disabled until verified merchant configuration is completed.';
  END IF;

  -- Verify address ownership and build immutable address snapshot
  SELECT * INTO v_address
  FROM public.addresses
  WHERE id = p_address_id AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shipping address not found or unauthorized.';
  END IF;

  v_address_snapshot := jsonb_build_object(
    'label', v_address.label,
    'recipient_name', v_address.recipient_name,
    'phone', v_address.phone,
    'line1', v_address.line1,
    'line2', coalesce(v_address.line2, ''),
    'area', coalesce(v_address.area, ''),
    'city', v_address.city,
    'postal_code', v_address.postal_code,
    'country_code', v_address.country_code
  );

  -- Resolve order items from explicit payload or caller's authenticated DB cart
  IF p_items IS NOT NULL THEN
    IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
      RAISE EXCEPTION 'Order items cannot be empty.';
    END IF;
    v_effective_items := p_items;
  ELSE
    SELECT coalesce(
      jsonb_agg(jsonb_build_object('product_id', ci.product_id, 'quantity', ci.quantity)),
      '[]'::jsonb
    )
    INTO v_effective_items
    FROM public.cart_items ci
    WHERE ci.user_id = v_user_id;
  END IF;

  IF jsonb_array_length(v_effective_items) = 0 THEN
    RAISE EXCEPTION 'Cannot create order with an empty cart.';
  END IF;

  FOR v_elem IN SELECT value FROM jsonb_array_elements(v_effective_items)
  LOOP
    BEGIN
      v_pid := (v_elem ->> 'product_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Invalid product_id format in order items.';
    END;

    v_qty := coalesce((v_elem ->> 'quantity')::integer, 0);
    IF v_qty <= 0 OR v_qty > 99 THEN
      RAISE EXCEPTION 'Invalid item quantity (must be between 1 and 99).';
    END IF;
  END LOOP;

  SELECT COUNT(DISTINCT (elem ->> 'product_id')::uuid)
  INTO v_item_count
  FROM jsonb_array_elements(v_effective_items) AS elem;

  -- Lock products in deterministic UUID order (INNER JOIN avoids outer-join FOR UPDATE error)
  FOR v_line IN
    WITH aggregated AS (
      SELECT
        (elem ->> 'product_id')::uuid AS product_id,
        SUM((elem ->> 'quantity')::integer)::integer AS qty
      FROM jsonb_array_elements(v_effective_items) AS elem
      GROUP BY 1
    )
    SELECT
      a.product_id,
      a.qty,
      p.title,
      p.sku,
      p.price_poisha,
      p.stock_qty,
      p.is_active
    FROM aggregated a
    INNER JOIN public.products p ON p.id = a.product_id
    ORDER BY p.id ASC
    FOR UPDATE OF p
  LOOP
    v_locked_count := v_locked_count + 1;

    IF v_line.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Product "%" is currently unavailable.', v_line.title;
    END IF;

    IF v_line.qty <= 0 OR v_line.qty > 99 THEN
      RAISE EXCEPTION 'Invalid aggregated quantity for "%".', v_line.title;
    END IF;

    IF v_line.stock_qty < v_line.qty THEN
      RAISE EXCEPTION 'Insufficient stock for "%" (available: %, requested: %).',
        v_line.title, v_line.stock_qty, v_line.qty;
    END IF;

    v_subtotal_poisha := v_subtotal_poisha + (v_line.price_poisha * v_line.qty);
  END LOOP;

  IF v_locked_count <> v_item_count THEN
    RAISE EXCEPTION 'One or more requested products do not exist.';
  END IF;

  v_pricing := public.calculate_order_pricing(v_subtotal_poisha);
  v_order_number := public.generate_order_number();

  IF p_payment_method = 'cod' THEN
    v_initial_order_status := 'confirmed';
    v_initial_payment_status := 'unpaid';
    v_payment_provider := 'cod';
  ELSE
    v_initial_order_status := 'pending_payment';
    v_initial_payment_status := 'pending';
    v_payment_provider := v_settings.online_payment_mode;
  END IF;

  INSERT INTO public.orders (
    order_number,
    user_id,
    idempotency_key,
    status,
    payment_method,
    payment_status,
    currency,
    subtotal_poisha,
    tax_rate_bps_snapshot,
    tax_poisha,
    shipping_poisha,
    discount_poisha,
    total_poisha,
    shipping_address_snapshot,
    customer_note
  )
  VALUES (
    v_order_number,
    v_user_id,
    trim(p_idempotency_key),
    v_initial_order_status,
    p_payment_method,
    v_initial_payment_status,
    v_settings.currency,
    v_subtotal_poisha,
    (v_pricing ->> 'tax_rate_bps')::integer,
    (v_pricing ->> 'tax_poisha')::integer,
    (v_pricing ->> 'shipping_poisha')::integer,
    0,
    (v_pricing ->> 'total_poisha')::integer,
    v_address_snapshot,
    left(coalesce(trim(p_customer_note), ''), 500)
  )
  RETURNING id INTO v_order_id;

  -- Insert immutable order_items snapshots and reserve/decrement inventory
  FOR v_line IN
    WITH aggregated AS (
      SELECT
        (elem ->> 'product_id')::uuid AS product_id,
        SUM((elem ->> 'quantity')::integer)::integer AS qty
      FROM jsonb_array_elements(v_effective_items) AS elem
      GROUP BY 1
    )
    SELECT
      a.product_id,
      a.qty,
      p.title,
      p.sku,
      p.price_poisha
    FROM aggregated a
    JOIN public.products p ON p.id = a.product_id
    ORDER BY p.id ASC
  LOOP
    SELECT image_url INTO v_primary_img
    FROM public.product_images
    WHERE product_id = v_line.product_id
    ORDER BY is_primary DESC, display_order ASC
    LIMIT 1;

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_title_snapshot,
      sku_snapshot,
      image_url_snapshot,
      currency,
      unit_price_poisha,
      quantity,
      line_total_poisha
    )
    VALUES (
      v_order_id,
      v_line.product_id,
      v_line.title,
      v_line.sku,
      v_primary_img,
      v_settings.currency,
      v_line.price_poisha,
      v_line.qty,
      v_line.price_poisha * v_line.qty
    );

    UPDATE public.products
    SET stock_qty = stock_qty - v_line.qty
    WHERE id = v_line.product_id;
  END LOOP;

  -- Create initial payment and shipment rows
  INSERT INTO public.payments (
    order_id,
    user_id,
    idempotency_key,
    method,
    provider,
    status,
    currency,
    amount_poisha
  )
  VALUES (
    v_order_id,
    v_user_id,
    trim(p_idempotency_key) || ':payment',
    p_payment_method,
    v_payment_provider,
    v_initial_payment_status,
    v_settings.currency,
    (v_pricing ->> 'total_poisha')::integer
  )
  RETURNING id INTO v_payment_id;

  INSERT INTO public.shipments (order_id, status)
  VALUES (v_order_id, 'pending');

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, note)
  VALUES (
    v_order_id,
    NULL,
    v_initial_order_status,
    v_user_id,
    CASE WHEN p_payment_method = 'cod'
      THEN 'Order confirmed via Cash on Delivery.'
      ELSE 'Order created; awaiting verified online payment confirmation.'
    END
  );

  INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
  VALUES (
    v_user_id,
    v_order_id,
    'order_created',
    'Order ' || v_order_number || ' placed',
    CASE WHEN p_payment_method = 'cod'
      THEN 'Your Cash on Delivery order has been confirmed and queued for processing.'
      ELSE 'Your order is awaiting payment verification.'
    END,
    'account.html#orders/' || v_order_number
  );

  -- Clear authenticated cart after successful atomic order creation
  DELETE FROM public.cart_items WHERE user_id = v_user_id;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_id', v_payment_id,
    'status', v_initial_order_status,
    'payment_method', p_payment_method,
    'payment_status', v_initial_payment_status,
    'currency', v_settings.currency,
    'subtotal_poisha', v_subtotal_poisha,
    'tax_poisha', (v_pricing ->> 'tax_poisha')::integer,
    'shipping_poisha', (v_pricing ->> 'shipping_poisha')::integer,
    'total_poisha', (v_pricing ->> 'total_poisha')::integer
  );
END;
$$;

-- Customer cancellation before processing/shipment (restores reserved inventory atomically)
CREATE OR REPLACE FUNCTION public.cancel_customer_order(
  p_order_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_item record;
  v_next_payment_status public.payment_status;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or unauthorized.';
  END IF;

  IF v_order.status NOT IN ('pending_payment', 'confirmed') THEN
    RAISE EXCEPTION 'Order in status "%" can no longer be cancelled directly.', v_order.status;
  END IF;

  FOR v_item IN
    SELECT oi.product_id, oi.quantity
    FROM public.order_items oi
    JOIN public.products p ON p.id = oi.product_id
    WHERE oi.order_id = p_order_id
    ORDER BY oi.product_id ASC
    FOR UPDATE OF p
  LOOP
    UPDATE public.products
    SET stock_qty = stock_qty + v_item.quantity
    WHERE id = v_item.product_id;
  END LOOP;

  v_next_payment_status := CASE
    WHEN v_order.payment_status IN ('unpaid', 'pending', 'failed') THEN 'cancelled'::public.payment_status
    ELSE v_order.payment_status
  END;

  UPDATE public.orders
  SET
    status = 'cancelled',
    payment_status = v_next_payment_status,
    cancelled_at = now(),
    cancel_reason = coalesce(NULLIF(trim(p_reason), ''), 'Cancelled by customer')
  WHERE id = p_order_id;

  IF v_next_payment_status = 'cancelled' THEN
    UPDATE public.payments
    SET status = 'cancelled'
    WHERE order_id = p_order_id AND status IN ('unpaid', 'pending', 'failed');
  END IF;

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, note)
  VALUES (
    p_order_id,
    v_order.status,
    'cancelled',
    v_user_id,
    coalesce(NULLIF(trim(p_reason), ''), 'Cancelled by customer; inventory restored.')
  );

  INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
  VALUES (
    v_user_id,
    p_order_id,
    'order_cancelled',
    'Order ' || v_order.order_number || ' cancelled',
    'Your order has been cancelled and reserved inventory has been released.',
    'account.html#orders/' || v_order.order_number
  );

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'status', 'cancelled',
    'payment_status', v_next_payment_status
  );
END;
$$;

-- Customer return request foundation (for delivered orders)
CREATE OR REPLACE FUNCTION public.request_customer_return(
  p_order_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_order public.orders%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'Please provide a return reason (at least 5 characters).';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or unauthorized.';
  END IF;

  IF v_order.status <> 'delivered' THEN
    RAISE EXCEPTION 'Returns can only be requested for delivered orders.';
  END IF;

  UPDATE public.orders
  SET status = 'return_requested'
  WHERE id = p_order_id;

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, note)
  VALUES (p_order_id, 'delivered', 'return_requested', v_user_id, trim(p_reason));

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'status', 'return_requested'
  );
END;
$$;

-- Admin order status transition + audit + inventory restoration on cancellation
CREATE OR REPLACE FUNCTION public.admin_update_order_status(
  p_order_id uuid,
  p_new_status public.order_status,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_item record;
  v_valid boolean := false;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin authorization required.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.status = p_new_status THEN
    RETURN jsonb_build_object('order_id', p_order_id, 'status', v_order.status, 'unchanged', true);
  END IF;

  v_valid := CASE v_order.status
    WHEN 'pending_payment' THEN p_new_status IN ('confirmed', 'cancelled')
    WHEN 'confirmed' THEN p_new_status IN ('processing', 'packed', 'cancelled')
    WHEN 'processing' THEN p_new_status IN ('packed', 'shipped', 'cancelled')
    WHEN 'packed' THEN p_new_status IN ('shipped', 'cancelled')
    WHEN 'shipped' THEN p_new_status IN ('out_for_delivery', 'delivered')
    WHEN 'out_for_delivery' THEN p_new_status IN ('delivered')
    WHEN 'delivered' THEN p_new_status IN ('return_requested', 'returned')
    WHEN 'return_requested' THEN p_new_status IN ('returned', 'delivered')
    WHEN 'returned' THEN p_new_status IN ('refunded')
    ELSE false
  END;

  IF NOT v_valid THEN
    RAISE EXCEPTION 'Illegal order status transition from "%" to "%".', v_order.status, p_new_status;
  END IF;

  -- Restore stock if cancelling from a pre-shipped state
  IF p_new_status = 'cancelled' AND v_order.status IN ('pending_payment', 'confirmed', 'processing', 'packed') THEN
    FOR v_item IN
      SELECT oi.product_id, oi.quantity
      FROM public.order_items oi
      JOIN public.products p ON p.id = oi.product_id
      WHERE oi.order_id = p_order_id
      ORDER BY oi.product_id ASC
      FOR UPDATE OF p
    LOOP
      UPDATE public.products
      SET stock_qty = stock_qty + v_item.quantity
      WHERE id = v_item.product_id;
    END LOOP;
  END IF;

  UPDATE public.orders
  SET
    status = p_new_status,
    cancelled_at = CASE WHEN p_new_status = 'cancelled' THEN now() ELSE cancelled_at END,
    cancel_reason = CASE WHEN p_new_status = 'cancelled' THEN coalesce(NULLIF(trim(p_note), ''), 'Cancelled by admin') ELSE cancel_reason END
  WHERE id = p_order_id;

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, note)
  VALUES (
    p_order_id,
    v_order.status,
    p_new_status,
    v_actor_id,
    coalesce(NULLIF(trim(p_note), ''), 'Updated by admin')
  );

  INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
  VALUES (
    v_order.user_id,
    p_order_id,
    'order_status_updated',
    'Order ' || v_order.order_number || ' is now ' || replace(p_new_status::text, '_', ' '),
    coalesce(NULLIF(trim(p_note), ''), 'Your order status has been updated.'),
    'account.html#tracking/' || v_order.order_number
  );

  PERFORM public.record_admin_audit(
    v_actor_id,
    'order.status_updated',
    'orders',
    p_order_id::text,
    jsonb_build_object('status', v_order.status),
    jsonb_build_object('status', p_new_status, 'note', coalesce(p_note, ''))
  );

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'from_status', v_order.status,
    'to_status', p_new_status
  );
END;
$$;

-- Admin courier assignment & tracking update
CREATE OR REPLACE FUNCTION public.admin_assign_shipment(
  p_order_id uuid,
  p_courier_name text,
  p_tracking_number text,
  p_tracking_url text DEFAULT NULL,
  p_status public.shipment_status DEFAULT 'label_created',
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_before public.shipments%ROWTYPE;
  v_after public.shipments%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin authorization required.';
  END IF;

  IF p_courier_name IS NULL OR char_length(trim(p_courier_name)) < 2 THEN
    RAISE EXCEPTION 'Courier name is required.';
  END IF;

  IF p_tracking_number IS NULL OR char_length(trim(p_tracking_number)) < 3 THEN
    RAISE EXCEPTION 'Tracking number is required.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  SELECT * INTO v_before FROM public.shipments WHERE order_id = p_order_id FOR UPDATE;

  INSERT INTO public.shipments (
    order_id,
    courier_name,
    tracking_number,
    tracking_url,
    status,
    assigned_by,
    shipped_at,
    delivered_at,
    notes
  )
  VALUES (
    p_order_id,
    trim(p_courier_name),
    trim(p_tracking_number),
    NULLIF(trim(coalesce(p_tracking_url, '')), ''),
    p_status,
    v_actor_id,
    CASE WHEN p_status IN ('picked_up', 'in_transit', 'out_for_delivery', 'delivered') THEN now() ELSE NULL END,
    CASE WHEN p_status = 'delivered' THEN now() ELSE NULL END,
    coalesce(trim(p_notes), '')
  )
  ON CONFLICT (order_id) DO UPDATE SET
    courier_name = EXCLUDED.courier_name,
    tracking_number = EXCLUDED.tracking_number,
    tracking_url = EXCLUDED.tracking_url,
    status = EXCLUDED.status,
    assigned_by = EXCLUDED.assigned_by,
    shipped_at = COALESCE(public.shipments.shipped_at, EXCLUDED.shipped_at),
    delivered_at = COALESCE(public.shipments.delivered_at, EXCLUDED.delivered_at),
    notes = EXCLUDED.notes
  RETURNING * INTO v_after;

  INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
  VALUES (
    v_order.user_id,
    p_order_id,
    'shipment_updated',
    'Shipment update for ' || v_order.order_number,
    'Courier: ' || trim(p_courier_name) || ' · Tracking: ' || trim(p_tracking_number),
    'account.html#tracking/' || v_order.order_number
  );

  PERFORM public.record_admin_audit(
    v_actor_id,
    'shipment.updated',
    'shipments',
    v_after.id::text,
    CASE WHEN v_before.id IS NOT NULL THEN to_jsonb(v_before) ELSE NULL END,
    to_jsonb(v_after)
  );

  RETURN to_jsonb(v_after);
END;
$$;

-- Admin inventory adjustment with mandatory reason & audit trail
CREATE OR REPLACE FUNCTION public.admin_adjust_stock(
  p_product_id uuid,
  p_delta integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_product public.products%ROWTYPE;
  v_new_stock integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin authorization required.';
  END IF;

  IF p_delta = 0 THEN
    RAISE EXCEPTION 'Stock delta must be non-zero.';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'An inventory adjustment reason is required.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found.';
  END IF;

  v_new_stock := v_product.stock_qty + p_delta;
  IF v_new_stock < 0 THEN
    RAISE EXCEPTION 'Stock cannot become negative (current: %, delta: %).', v_product.stock_qty, p_delta;
  END IF;

  UPDATE public.products
  SET stock_qty = v_new_stock
  WHERE id = p_product_id;

  PERFORM public.record_admin_audit(
    v_actor_id,
    'product.stock_adjusted',
    'products',
    p_product_id::text,
    jsonb_build_object('stock_qty', v_product.stock_qty),
    jsonb_build_object('stock_qty', v_new_stock, 'delta', p_delta, 'reason', trim(p_reason))
  );

  RETURN jsonb_build_object(
    'product_id', p_product_id,
    'previous_stock', v_product.stock_qty,
    'new_stock', v_new_stock
  );
END;
$$;

-- Admin marks Cash on Delivery collected after delivery
CREATE OR REPLACE FUNCTION public.admin_mark_cod_collected(
  p_order_id uuid,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_order public.orders%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin authorization required.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.payment_method <> 'cod' THEN
    RAISE EXCEPTION 'Only Cash on Delivery orders can use COD collection confirmation.';
  END IF;

  IF v_order.status <> 'delivered' THEN
    RAISE EXCEPTION 'COD collection requires order to be in "delivered" status first.';
  END IF;

  UPDATE public.payments
  SET status = 'paid', paid_at = coalesce(paid_at, now())
  WHERE order_id = p_order_id AND method = 'cod';

  UPDATE public.orders
  SET payment_status = 'paid'
  WHERE id = p_order_id;

  PERFORM public.record_admin_audit(
    v_actor_id,
    'payment.cod_collected',
    'orders',
    p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status),
    jsonb_build_object('payment_status', 'paid', 'note', coalesce(p_note, ''))
  );

  RETURN jsonb_build_object('order_id', p_order_id, 'payment_status', 'paid');
END;
$$;

-- Admin refund recording foundation
CREATE OR REPLACE FUNCTION public.admin_record_refund(
  p_order_id uuid,
  p_refund_poisha integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_next_refunded integer;
  v_next_payment_status public.payment_status;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin authorization required.';
  END IF;

  IF p_refund_poisha <= 0 THEN
    RAISE EXCEPTION 'Refund amount must be positive.';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Refund reason is required.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id AND status IN ('paid', 'partially_refunded')
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No paid payment found to refund for this order.';
  END IF;

  v_next_refunded := v_payment.refunded_poisha + p_refund_poisha;
  IF v_next_refunded > v_payment.amount_poisha THEN
    RAISE EXCEPTION 'Refund exceeds paid amount.';
  END IF;

  v_next_payment_status := CASE
    WHEN v_next_refunded = v_payment.amount_poisha THEN 'refunded'::public.payment_status
    ELSE 'partially_refunded'::public.payment_status
  END;

  UPDATE public.payments
  SET
    refunded_poisha = v_next_refunded,
    status = v_next_payment_status,
    refund_reason = trim(p_reason)
  WHERE id = v_payment.id;

  UPDATE public.orders
  SET
    payment_status = v_next_payment_status,
    status = CASE WHEN v_next_payment_status = 'refunded' THEN 'refunded'::public.order_status ELSE status END
  WHERE id = p_order_id;

  PERFORM public.record_admin_audit(
    v_actor_id,
    'payment.refund_recorded',
    'payments',
    v_payment.id::text,
    jsonb_build_object('refunded_poisha', v_payment.refunded_poisha, 'status', v_payment.status),
    jsonb_build_object('refunded_poisha', v_next_refunded, 'status', v_next_payment_status, 'reason', trim(p_reason))
  );

  RETURN jsonb_build_object(
    'payment_id', v_payment.id,
    'refunded_poisha', v_next_refunded,
    'payment_status', v_next_payment_status
  );
END;
$$;

-- Trusted Server-Side Online Payment Confirmation (service_role ONLY — never browser accessible)
CREATE OR REPLACE FUNCTION public.server_confirm_online_payment(
  p_payment_id uuid,
  p_provider text,
  p_provider_reference text,
  p_paid_amount_poisha integer,
  p_provider_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_payment public.payments%ROWTYPE;
  v_order public.orders%ROWTYPE;
BEGIN
  IF v_jwt_role <> 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Forbidden: server_confirm_online_payment requires service_role execution.';
  END IF;

  IF p_provider_reference IS NULL OR char_length(trim(p_provider_reference)) < 3 THEN
    RAISE EXCEPTION 'Gateway provider reference is required.';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_payment.order_id FOR UPDATE;

  -- Idempotency check if webhook is replayed
  IF v_payment.status = 'paid' THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'payment_id', v_payment.id,
      'order_id', v_order.id,
      'payment_status', 'paid'
    );
  END IF;

  IF p_paid_amount_poisha <> v_payment.amount_poisha OR p_paid_amount_poisha <> v_order.total_poisha THEN
    RAISE EXCEPTION 'Payment amount mismatch (expected %, received %).', v_order.total_poisha, p_paid_amount_poisha;
  END IF;

  UPDATE public.payments
  SET
    provider = trim(p_provider),
    provider_reference = trim(p_provider_reference),
    status = 'paid',
    provider_payload = coalesce(p_provider_payload, '{}'::jsonb),
    paid_at = now()
  WHERE id = v_payment.id;

  UPDATE public.orders
  SET
    payment_status = 'paid',
    status = CASE WHEN status = 'pending_payment' THEN 'confirmed'::public.order_status ELSE status END
  WHERE id = v_order.id;

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, note)
  VALUES (
    v_order.id,
    v_order.status,
    CASE WHEN v_order.status = 'pending_payment' THEN 'confirmed'::public.order_status ELSE v_order.status END,
    NULL,
    'Online payment verified by server webhook (' || trim(p_provider) || ').'
  );

  INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
  VALUES (
    v_order.user_id,
    v_order.id,
    'payment_confirmed',
    'Payment confirmed for ' || v_order.order_number,
    'Your online payment was verified and your order is confirmed.',
    'account.html#orders/' || v_order.order_number
  );

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'payment_id', v_payment.id,
    'order_id', v_order.id,
    'payment_status', 'paid',
    'order_status', 'confirmed'
  );
END;
$$;

-- Restrict RPC EXECUTE privileges strictly by role
REVOKE ALL ON FUNCTION public.generate_order_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.calculate_order_pricing(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_order_pricing(integer) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.sync_guest_cart_items(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_guest_cart_items(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.create_order_atomic(uuid, public.payment_method, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(uuid, public.payment_method, text, text, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_customer_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_customer_order(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.request_customer_return(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_customer_return(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_order_status(uuid, public.order_status, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_order_status(uuid, public.order_status, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_assign_shipment(uuid, text, text, text, public.shipment_status, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_shipment(uuid, text, text, text, public.shipment_status, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_adjust_stock(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_adjust_stock(uuid, integer, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_mark_cod_collected(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_cod_collected(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_record_refund(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_refund(uuid, integer, text) TO authenticated;

REVOKE ALL ON FUNCTION public.server_confirm_online_payment(uuid, text, text, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.server_confirm_online_payment(uuid, text, text, integer, jsonb) TO service_role;
