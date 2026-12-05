-- ============================================================================
-- AromaByte Migration 010: Multi-Currency & International Shipping RLS + RPCs
-- Drops single-currency Phase 1 function signatures to prevent overload conflicts.
-- ============================================================================

-- 1. Enable RLS on newly introduced currency & shipping tables
ALTER TABLE public.currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.currency_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_zone_countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_rates ENABLE ROW LEVEL SECURITY;

-- Public active read; admin-only write
DROP POLICY IF EXISTS currencies_public_read ON public.currencies;
CREATE POLICY currencies_public_read
  ON public.currencies FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS currencies_admin_write ON public.currencies;
CREATE POLICY currencies_admin_write
  ON public.currencies FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS currency_rates_public_read ON public.currency_rates;
CREATE POLICY currency_rates_public_read
  ON public.currency_rates FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS currency_rates_admin_write ON public.currency_rates;
CREATE POLICY currency_rates_admin_write
  ON public.currency_rates FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS shipping_zones_public_read ON public.shipping_zones;
CREATE POLICY shipping_zones_public_read
  ON public.shipping_zones FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS shipping_zones_admin_write ON public.shipping_zones;
CREATE POLICY shipping_zones_admin_write
  ON public.shipping_zones FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS shipping_zone_countries_public_read ON public.shipping_zone_countries;
CREATE POLICY shipping_zone_countries_public_read
  ON public.shipping_zone_countries FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS shipping_zone_countries_admin_write ON public.shipping_zone_countries;
CREATE POLICY shipping_zone_countries_admin_write
  ON public.shipping_zone_countries FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS shipping_methods_public_read ON public.shipping_methods;
CREATE POLICY shipping_methods_public_read
  ON public.shipping_methods FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS shipping_methods_admin_write ON public.shipping_methods;
CREATE POLICY shipping_methods_admin_write
  ON public.shipping_methods FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS shipping_rates_public_read ON public.shipping_rates;
CREATE POLICY shipping_rates_public_read
  ON public.shipping_rates FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS shipping_rates_admin_write ON public.shipping_rates;
CREATE POLICY shipping_rates_admin_write
  ON public.shipping_rates FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. Drop Phase 1 single-currency overloaded RPCs cleanly
DROP FUNCTION IF EXISTS public.calculate_order_pricing(integer);
DROP FUNCTION IF EXISTS public.create_order_atomic(uuid, public.payment_method, text, text, jsonb);
DROP FUNCTION IF EXISTS public.admin_record_refund(uuid, integer, text);
DROP FUNCTION IF EXISTS public.server_confirm_online_payment(uuid, text, text, integer, jsonb);

-- 3. Integer Minor-Unit Conversion Helper (BDT poisha -> BDT poisha or USD cents via exact numeric)
CREATE OR REPLACE FUNCTION public.convert_base_poisha_to_minor(
  p_base_poisha integer,
  p_target_currency char(3),
  p_bdt_per_unit numeric,
  p_usd_override_cents integer DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_poisha integer := GREATEST(0, coalesce(p_base_poisha, 0));
BEGIN
  IF p_target_currency = 'BDT' THEN
    RETURN v_poisha;
  END IF;

  IF p_target_currency = 'USD' THEN
    IF p_usd_override_cents IS NOT NULL AND p_usd_override_cents >= 0 THEN
      RETURN p_usd_override_cents;
    END IF;
    IF p_bdt_per_unit IS NULL OR p_bdt_per_unit <= 0 THEN
      RAISE EXCEPTION 'Invalid exchange rate for USD conversion.';
    END IF;
    -- Since both BDT (100 poisha) and USD (100 cents) have minor exponent 2:
    -- usd_cents = round(bdt_poisha / bdt_per_usd)
    RETURN round(v_poisha::numeric / p_bdt_per_unit)::integer;
  END IF;

  RAISE EXCEPTION 'Unsupported currency: %', p_target_currency;
END;
$$;

-- 4. Resolve destination country (+ optional city) to an active shipping zone
CREATE OR REPLACE FUNCTION public.resolve_shipping_zone(
  p_country_code char(2),
  p_city text DEFAULT NULL
)
RETURNS public.shipping_zones
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_country char(2) := upper(trim(coalesce(p_country_code, '')));
  v_city text := lower(trim(coalesce(p_city, '')));
  v_zone public.shipping_zones%ROWTYPE;
BEGIN
  IF v_country !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Valid ISO-2 destination country code is required.';
  END IF;

  -- 1) City-specific active mapping (e.g., BD + Dhaka Metro)
  IF v_city <> '' THEN
    SELECT z.* INTO v_zone
    FROM public.shipping_zone_countries m
    JOIN public.shipping_zones z ON z.id = m.zone_id
    WHERE m.is_active = true
      AND z.is_active = true
      AND m.country_code = v_country
      AND m.city_pattern IS NOT NULL
      AND v_city LIKE lower(m.city_pattern)
    ORDER BY z.priority ASC
    LIMIT 1;

    IF FOUND THEN
      RETURN v_zone;
    END IF;
  END IF;

  -- 2) Whole-country active mapping
  SELECT z.* INTO v_zone
  FROM public.shipping_zone_countries m
  JOIN public.shipping_zones z ON z.id = m.zone_id
  WHERE m.is_active = true
    AND z.is_active = true
    AND m.country_code = v_country
    AND m.city_pattern IS NULL
  ORDER BY z.priority ASC
  LIMIT 1;

  IF FOUND THEN
    RETURN v_zone;
  END IF;

  -- 3) International fallback zone (only for non-BD destinations)
  IF v_country <> 'BD' THEN
    SELECT z.* INTO v_zone
    FROM public.shipping_zones z
    WHERE z.scope = 'international'
      AND z.is_fallback = true
      AND z.is_active = true
    ORDER BY z.priority ASC
    LIMIT 1;

    IF FOUND THEN
      RETURN v_zone;
    END IF;
  END IF;

  RAISE EXCEPTION 'No active shipping zone configured for destination "%".', v_country;
END;
$$;

-- 5. Authoritative Shipping Charge Calculator (Weight + Package Oversized + Handling + Free Threshold)
CREATE OR REPLACE FUNCTION public.calculate_shipping_quote(
  p_country_code char(2),
  p_city text,
  p_currency char(3),
  p_shipping_method_id uuid,
  p_subtotal_minor integer,
  p_total_weight_grams integer,
  p_has_oversized boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_zone public.shipping_zones%ROWTYPE;
  v_method public.shipping_methods%ROWTYPE;
  v_rate public.shipping_rates%ROWTYPE;
  v_rate_currency char(3);
  v_rate_bdt_per_usd numeric(12,4) := 1.0000;
  v_weight integer := GREATEST(1, coalesce(p_total_weight_grams, 500));
  v_excess_grams integer := 0;
  v_extra_steps integer := 0;
  v_raw_shipping_minor integer := 0;
  v_shipping_minor integer := 0;
  v_free_threshold_minor integer;
  v_convert_rate numeric(12,4) := 1.0000;
BEGIN
  IF p_currency NOT IN ('BDT', 'USD') THEN
    RAISE EXCEPTION 'Unsupported currency "%". Supported currencies: BDT, USD.', p_currency;
  END IF;

  v_zone := public.resolve_shipping_zone(p_country_code, p_city);

  IF p_shipping_method_id IS NULL THEN
    SELECT m.* INTO v_method
    FROM public.shipping_methods m
    WHERE m.scope = v_zone.scope
      AND m.is_active = true
    ORDER BY (m.service_tier = 'standard') DESC, m.display_order ASC
    LIMIT 1;
  ELSE
    SELECT m.* INTO v_method
    FROM public.shipping_methods m
    WHERE m.id = p_shipping_method_id
      AND m.is_active = true;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shipping method is unavailable.';
  END IF;

  IF v_method.scope <> v_zone.scope THEN
    RAISE EXCEPTION 'Shipping method "%" (%) is invalid for % zone "%".',
      v_method.name, v_method.scope, v_zone.scope, v_zone.name;
  END IF;

  -- Prefer exact currency rate; fallback to zone default currency converted via active currency_rates
  SELECT r.* INTO v_rate
  FROM public.shipping_rates r
  WHERE r.zone_id = v_zone.id
    AND r.method_id = v_method.id
    AND r.currency = p_currency
    AND r.is_active = true
    AND v_weight >= r.min_weight_grams
    AND (r.max_weight_grams IS NULL OR v_weight <= r.max_weight_grams)
  ORDER BY r.min_weight_grams DESC
  LIMIT 1;

  IF FOUND THEN
    v_rate_currency := p_currency;
  ELSE
    SELECT r.* INTO v_rate
    FROM public.shipping_rates r
    WHERE r.zone_id = v_zone.id
      AND r.method_id = v_method.id
      AND r.currency = v_zone.default_currency
      AND r.is_active = true
      AND v_weight >= r.min_weight_grams
      AND (r.max_weight_grams IS NULL OR v_weight <= r.max_weight_grams)
    ORDER BY r.min_weight_grams DESC
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No active shipping rate configured for zone "%" and method "%".',
        v_zone.name, v_method.name;
    END IF;
    v_rate_currency := v_zone.default_currency;
  END IF;

  IF v_rate.pricing_model IN ('weight_tiered', 'package_tiered') THEN
    v_excess_grams := GREATEST(0, v_weight - v_rate.included_weight_grams);
    IF v_excess_grams > 0 THEN
      v_extra_steps := ((v_excess_grams + v_rate.weight_step_grams - 1) / v_rate.weight_step_grams);
    END IF;
  END IF;

  v_raw_shipping_minor :=
    v_rate.base_rate_minor
    + v_rate.handling_fee_minor
    + (v_extra_steps * v_rate.per_step_rate_minor)
    + CASE WHEN p_has_oversized THEN v_rate.oversized_surcharge_minor ELSE 0 END;

  -- Convert rate currency -> target order currency if cross-currency fallback was used
  IF v_rate_currency <> p_currency THEN
    SELECT bdt_per_unit INTO v_rate_bdt_per_usd
    FROM public.currency_rates
    WHERE base_currency = 'BDT' AND target_currency = 'USD' AND is_active = true
    LIMIT 1;

    IF NOT FOUND OR v_rate_bdt_per_usd <= 0 THEN
      RAISE EXCEPTION 'Active BDT->USD exchange rate missing for cross-currency shipping conversion.';
    END IF;

    IF v_rate_currency = 'BDT' AND p_currency = 'USD' THEN
      v_raw_shipping_minor := round(v_raw_shipping_minor::numeric / v_rate_bdt_per_usd)::integer;
      v_free_threshold_minor := CASE
        WHEN v_rate.free_shipping_threshold_minor IS NOT NULL
        THEN round(v_rate.free_shipping_threshold_minor::numeric / v_rate_bdt_per_usd)::integer
        ELSE NULL
      END;
    ELSIF v_rate_currency = 'USD' AND p_currency = 'BDT' THEN
      v_raw_shipping_minor := round(v_raw_shipping_minor::numeric * v_rate_bdt_per_usd)::integer;
      v_free_threshold_minor := CASE
        WHEN v_rate.free_shipping_threshold_minor IS NOT NULL
        THEN round(v_rate.free_shipping_threshold_minor::numeric * v_rate_bdt_per_usd)::integer
        ELSE NULL
      END;
    END IF;
  ELSE
    v_free_threshold_minor := v_rate.free_shipping_threshold_minor;
  END IF;

  IF p_subtotal_minor <= 0 THEN
    v_shipping_minor := 0;
  ELSIF v_free_threshold_minor IS NOT NULL AND p_subtotal_minor >= v_free_threshold_minor THEN
    v_shipping_minor := 0;
  ELSE
    v_shipping_minor := v_raw_shipping_minor;
  END IF;

  RETURN jsonb_build_object(
    'zone_id', v_zone.id,
    'zone_code', v_zone.code,
    'zone_name', v_zone.name,
    'scope', v_zone.scope,
    'zone_tax_rate_bps', v_zone.tax_rate_bps,
    'method_id', v_method.id,
    'method_code', v_method.code,
    'method_name', v_method.name,
    'service_tier', v_method.service_tier,
    'transport_mode', v_method.transport_mode,
    'supports_cod', v_method.supports_cod,
    'currency', p_currency,
    'rate_id', v_rate.id,
    'rate_currency', v_rate_currency,
    'base_rate_minor', v_rate.base_rate_minor,
    'handling_fee_minor', v_rate.handling_fee_minor,
    'extra_weight_steps', v_extra_steps,
    'oversized_applied', p_has_oversized,
    'free_shipping_threshold_minor', v_free_threshold_minor,
    'shipping_minor', v_shipping_minor,
    'estimated_min_days', v_rate.estimated_min_days,
    'estimated_max_days', v_rate.estimated_max_days
  );
END;
$$;

-- 6. Updated Server-Authoritative Multi-Currency Pricing Calculator
CREATE OR REPLACE FUNCTION public.calculate_order_pricing(
  p_subtotal_minor integer,
  p_currency char(3) DEFAULT 'BDT',
  p_country_code char(2) DEFAULT 'BD',
  p_city text DEFAULT NULL,
  p_shipping_method_id uuid DEFAULT NULL,
  p_total_weight_grams integer DEFAULT 500,
  p_has_oversized boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.store_settings%ROWTYPE;
  v_shipping_quote jsonb;
  v_subtotal integer := GREATEST(0, coalesce(p_subtotal_minor, 0));
  v_tax_bps integer := 0;
  v_tax_minor integer := 0;
  v_shipping_minor integer := 0;
  v_total_minor integer := 0;
BEGIN
  IF p_currency NOT IN ('BDT', 'USD') THEN
    RAISE EXCEPTION 'Unsupported currency "%".', p_currency;
  END IF;

  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE key = 'default'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store pricing configuration missing.';
  END IF;

  v_shipping_quote := public.calculate_shipping_quote(
    p_country_code,
    p_city,
    p_currency,
    p_shipping_method_id,
    v_subtotal,
    p_total_weight_grams,
    p_has_oversized
  );

  v_tax_bps := coalesce(
    (v_shipping_quote ->> 'zone_tax_rate_bps')::integer,
    CASE WHEN (v_shipping_quote ->> 'scope') = 'domestic'
      THEN v_settings.tax_rate_bps
      ELSE v_settings.international_tax_rate_bps
    END
  );

  v_tax_minor := round((v_subtotal::numeric * v_tax_bps::numeric) / 10000.0)::integer;
  v_shipping_minor := coalesce((v_shipping_quote ->> 'shipping_minor')::integer, 0);
  v_total_minor := v_subtotal + v_tax_minor + v_shipping_minor;

  RETURN jsonb_build_object(
    'currency', p_currency,
    'subtotal_minor', v_subtotal,
    'tax_rate_bps', v_tax_bps,
    'tax_minor', v_tax_minor,
    'shipping_minor', v_shipping_minor,
    'total_minor', v_total_minor,
    'shipping_quote', v_shipping_quote
  );
END;
$$;

-- 7. Updated Transaction-Safe Multi-Currency Order Creation RPC
--    Never trusts browser country, exchange rate, converted price, or shipping charge.
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_address_id uuid,
  p_payment_method public.payment_method,
  p_idempotency_key text,
  p_shipping_method_id uuid DEFAULT NULL,
  p_requested_currency char(3) DEFAULT NULL,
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
  v_rate_row public.currency_rates%ROWTYPE;
  v_order_currency char(3);
  v_bdt_per_usd numeric(12,4) := 1.0000;
  v_exchange_snapshot jsonb;
  v_pricing jsonb;
  v_shipping_quote jsonb;
  v_order_id uuid;
  v_order_number text;
  v_payment_id uuid;
  v_initial_order_status public.order_status;
  v_initial_payment_status public.payment_status;
  v_payment_provider text;
  v_base_subtotal_poisha integer := 0;
  v_subtotal_minor integer := 0;
  v_total_weight_grams integer := 0;
  v_has_oversized boolean := false;
  v_line record;
  v_unit_minor integer;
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

  -- Idempotency replay check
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
      'total_minor', v_existing_order.total_minor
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

  -- Authoritative destination country/city read strictly from user's verified address row
  SELECT * INTO v_address
  FROM public.addresses
  WHERE id = p_address_id AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shipping address not found or unauthorized.';
  END IF;

  -- Determine authoritative currency:
  -- Default based on destination country (BD -> BDT, outside BD -> USD),
  -- allowing manual fallback currency only when enforce_destination_currency = false.
  IF p_requested_currency IS NOT NULL AND p_requested_currency NOT IN ('BDT', 'USD') THEN
    RAISE EXCEPTION 'Unsupported currency "%".', p_requested_currency;
  END IF;

  IF v_settings.enforce_destination_currency OR p_requested_currency IS NULL THEN
    v_order_currency := CASE
      WHEN upper(v_address.country_code) = 'BD' THEN 'BDT'
      ELSE v_settings.international_currency
    END;
  ELSE
    v_order_currency := p_requested_currency;
  END IF;

  -- Lock in active server-side exchange rate snapshot
  SELECT * INTO v_rate_row
  FROM public.currency_rates
  WHERE base_currency = 'BDT'
    AND target_currency = v_order_currency
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active exchange rate unavailable for currency "%".', v_order_currency;
  END IF;

  v_bdt_per_usd := v_rate_row.bdt_per_unit;
  v_exchange_snapshot := jsonb_build_object(
    'rate_id', v_rate_row.id,
    'base_currency', 'BDT',
    'target_currency', v_order_currency,
    'bdt_per_unit', v_bdt_per_usd,
    'source', v_rate_row.source,
    'captured_at', now()
  );

  v_address_snapshot := jsonb_build_object(
    'label', v_address.label,
    'recipient_name', v_address.recipient_name,
    'phone', v_address.phone,
    'line1', v_address.line1,
    'line2', coalesce(v_address.line2, ''),
    'area', coalesce(v_address.area, ''),
    'city', v_address.city,
    'postal_code', v_address.postal_code,
    'country_code', upper(v_address.country_code)
  );

  -- Resolve order items from explicit payload or authenticated DB cart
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

  -- Lock products in deterministic UUID order (deadlock-free) and accumulate authoritative totals & weight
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
      p.base_price_poisha,
      p.usd_override_cents,
      p.weight_grams,
      p.is_oversized,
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

    v_unit_minor := public.convert_base_poisha_to_minor(
      v_line.base_price_poisha,
      v_order_currency,
      v_bdt_per_usd,
      v_line.usd_override_cents
    );

    v_base_subtotal_poisha := v_base_subtotal_poisha + (v_line.base_price_poisha * v_line.qty);
    v_subtotal_minor := v_subtotal_minor + (v_unit_minor * v_line.qty);
    v_total_weight_grams := v_total_weight_grams + (v_line.weight_grams * v_line.qty);
    v_has_oversized := v_has_oversized OR v_line.is_oversized;
  END LOOP;

  IF v_locked_count <> v_item_count THEN
    RAISE EXCEPTION 'One or more requested products do not exist.';
  END IF;

  -- Compute authoritative shipping & tax from destination address + weight + method + store_settings
  v_pricing := public.calculate_order_pricing(
    v_subtotal_minor,
    v_order_currency,
    upper(v_address.country_code),
    v_address.city,
    p_shipping_method_id,
    v_total_weight_grams,
    v_has_oversized
  );
  v_shipping_quote := v_pricing -> 'shipping_quote';

  IF p_payment_method = 'cod' AND coalesce((v_shipping_quote ->> 'supports_cod')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Cash on Delivery is unavailable for shipping method "%" or international destinations.',
      v_shipping_quote ->> 'method_name';
  END IF;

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
    base_currency,
    base_subtotal_poisha,
    exchange_rate_bdt_per_usd,
    exchange_rate_snapshot,
    subtotal_minor,
    tax_rate_bps_snapshot,
    tax_minor,
    shipping_minor,
    discount_minor,
    total_minor,
    total_weight_grams,
    shipping_zone_id,
    shipping_method_id,
    shipping_rate_snapshot,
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
    v_order_currency,
    'BDT',
    v_base_subtotal_poisha,
    v_bdt_per_usd,
    v_exchange_snapshot,
    v_subtotal_minor,
    (v_pricing ->> 'tax_rate_bps')::integer,
    (v_pricing ->> 'tax_minor')::integer,
    (v_pricing ->> 'shipping_minor')::integer,
    0,
    (v_pricing ->> 'total_minor')::integer,
    v_total_weight_grams,
    (v_shipping_quote ->> 'zone_id')::uuid,
    (v_shipping_quote ->> 'method_id')::uuid,
    v_shipping_quote,
    v_address_snapshot,
    left(coalesce(trim(p_customer_note), ''), 500)
  )
  RETURNING id INTO v_order_id;

  -- Insert immutable order_items snapshots and decrement inventory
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
      p.base_price_poisha,
      p.usd_override_cents,
      p.weight_grams
    FROM aggregated a
    JOIN public.products p ON p.id = a.product_id
    ORDER BY p.id ASC
  LOOP
    SELECT image_url INTO v_primary_img
    FROM public.product_images
    WHERE product_id = v_line.product_id
    ORDER BY is_primary DESC, display_order ASC
    LIMIT 1;

    v_unit_minor := public.convert_base_poisha_to_minor(
      v_line.base_price_poisha,
      v_order_currency,
      v_bdt_per_usd,
      v_line.usd_override_cents
    );

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_title_snapshot,
      sku_snapshot,
      image_url_snapshot,
      currency,
      base_unit_price_poisha,
      unit_price_minor,
      unit_weight_grams,
      quantity,
      line_total_minor
    )
    VALUES (
      v_order_id,
      v_line.product_id,
      v_line.title,
      v_line.sku,
      v_primary_img,
      v_order_currency,
      v_line.base_price_poisha,
      v_unit_minor,
      v_line.weight_grams,
      v_line.qty,
      v_unit_minor * v_line.qty
    );

    UPDATE public.products
    SET stock_qty = stock_qty - v_line.qty
    WHERE id = v_line.product_id;
  END LOOP;

  INSERT INTO public.payments (
    order_id,
    user_id,
    idempotency_key,
    method,
    provider,
    status,
    currency,
    amount_minor
  )
  VALUES (
    v_order_id,
    v_user_id,
    trim(p_idempotency_key) || ':payment',
    p_payment_method,
    v_payment_provider,
    v_initial_payment_status,
    v_order_currency,
    (v_pricing ->> 'total_minor')::integer
  )
  RETURNING id INTO v_payment_id;

  INSERT INTO public.shipments (
    order_id,
    shipping_method_id,
    service_tier,
    estimated_min_days,
    estimated_max_days,
    status
  )
  VALUES (
    v_order_id,
    (v_shipping_quote ->> 'method_id')::uuid,
    v_shipping_quote ->> 'service_tier',
    (v_shipping_quote ->> 'estimated_min_days')::integer,
    (v_shipping_quote ->> 'estimated_max_days')::integer,
    'pending'
  );

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, note)
  VALUES (
    v_order_id,
    NULL,
    v_initial_order_status,
    v_user_id,
    CASE WHEN p_payment_method = 'cod'
      THEN 'Order confirmed via Cash on Delivery (' || (v_shipping_quote ->> 'method_name') || ').'
      ELSE 'Order created (' || v_order_currency || '); awaiting verified online payment confirmation.'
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
      ELSE 'Your order is awaiting server-verified payment confirmation.'
    END,
    'account.html#orders/' || v_order_number
  );

  DELETE FROM public.cart_items WHERE user_id = v_user_id;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_id', v_payment_id,
    'status', v_initial_order_status,
    'payment_method', p_payment_method,
    'payment_status', v_initial_payment_status,
    'currency', v_order_currency,
    'exchange_rate_bdt_per_usd', v_bdt_per_usd,
    'subtotal_minor', v_subtotal_minor,
    'tax_minor', (v_pricing ->> 'tax_minor')::integer,
    'shipping_minor', (v_pricing ->> 'shipping_minor')::integer,
    'total_minor', (v_pricing ->> 'total_minor')::integer,
    'shipping_zone', v_shipping_quote ->> 'zone_name',
    'shipping_method', v_shipping_quote ->> 'method_name'
  );
END;
$$;

-- 8. Updated Multi-Currency Admin Refund RPC
CREATE OR REPLACE FUNCTION public.admin_record_refund(
  p_order_id uuid,
  p_refund_minor integer,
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

  IF p_refund_minor <= 0 THEN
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

  v_next_refunded := v_payment.refunded_minor + p_refund_minor;
  IF v_next_refunded > v_payment.amount_minor THEN
    RAISE EXCEPTION 'Refund exceeds paid amount.';
  END IF;

  v_next_payment_status := CASE
    WHEN v_next_refunded = v_payment.amount_minor THEN 'refunded'::public.payment_status
    ELSE 'partially_refunded'::public.payment_status
  END;

  UPDATE public.payments
  SET
    refunded_minor = v_next_refunded,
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
    jsonb_build_object('currency', v_payment.currency, 'refunded_minor', v_payment.refunded_minor, 'status', v_payment.status),
    jsonb_build_object('currency', v_payment.currency, 'refunded_minor', v_next_refunded, 'status', v_next_payment_status, 'reason', trim(p_reason))
  );

  RETURN jsonb_build_object(
    'payment_id', v_payment.id,
    'currency', v_payment.currency,
    'refunded_minor', v_next_refunded,
    'payment_status', v_next_payment_status
  );
END;
$$;

-- 9. Updated Trusted Server-Side Online Payment Confirmation (validates currency + minor units)
CREATE OR REPLACE FUNCTION public.server_confirm_online_payment(
  p_payment_id uuid,
  p_provider text,
  p_provider_reference text,
  p_currency char(3),
  p_paid_amount_minor integer,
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

  IF v_payment.status = 'paid' THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'payment_id', v_payment.id,
      'order_id', v_order.id,
      'currency', v_payment.currency,
      'payment_status', 'paid'
    );
  END IF;

  IF p_currency <> v_payment.currency OR p_currency <> v_order.currency THEN
    RAISE EXCEPTION 'Payment currency mismatch (expected %, received %).', v_order.currency, p_currency;
  END IF;

  IF p_paid_amount_minor <> v_payment.amount_minor OR p_paid_amount_minor <> v_order.total_minor THEN
    RAISE EXCEPTION 'Payment amount mismatch (expected %, received %).', v_order.total_minor, p_paid_amount_minor;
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
    'Online payment verified by server webhook (' || trim(p_provider) || ' · ' || p_currency || ').'
  );

  INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
  VALUES (
    v_order.user_id,
    v_order.id,
    'payment_confirmed',
    'Payment confirmed for ' || v_order.order_number,
    'Your online payment (' || p_currency || ') was verified and your order is confirmed.',
    'account.html#orders/' || v_order.order_number
  );

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'payment_id', v_payment.id,
    'order_id', v_order.id,
    'currency', v_payment.currency,
    'payment_status', 'paid',
    'order_status', 'confirmed'
  );
END;
$$;

-- 10. Explicit Function Execution Privileges
REVOKE ALL ON FUNCTION public.convert_base_poisha_to_minor(integer, char, numeric, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.convert_base_poisha_to_minor(integer, char, numeric, integer) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.resolve_shipping_zone(char, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_shipping_zone(char, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.calculate_shipping_quote(char, text, char, uuid, integer, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_shipping_quote(char, text, char, uuid, integer, integer, boolean) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.calculate_order_pricing(integer, char, char, text, uuid, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_order_pricing(integer, char, char, text, uuid, integer, boolean) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.create_order_atomic(uuid, public.payment_method, text, uuid, char, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(uuid, public.payment_method, text, uuid, char, text, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_record_refund(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_refund(uuid, integer, text) TO authenticated;

REVOKE ALL ON FUNCTION public.server_confirm_online_payment(uuid, text, text, char, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.server_confirm_online_payment(uuid, text, text, char, integer, jsonb) TO service_role;
