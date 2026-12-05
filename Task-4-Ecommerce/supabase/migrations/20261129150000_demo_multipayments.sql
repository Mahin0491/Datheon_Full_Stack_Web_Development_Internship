-- ============================================================================
-- AromaByte Migration 012: Demo-Only Multi-Payment Architecture & Ledger
-- Strictly additive migration preserving Migrations 001–011 intact:
--   - Keeps `store_settings.online_payment_enabled = false` (real gateway disabled).
--   - Adds separate `store_settings.demo_payments_enabled` flag without altering
--     real-gateway `online_payment_mode` ('sandbox' | 'live').
--   - Extends `public.orders` and `public.payments` with `payment_channel`,
--     `is_demo`, and simulated COD collection metadata without duplicating tables.
--   - Adds immutable append-only `public.payment_transactions` ledger enforcing
--     `DEMO-%` references for simulated rows and rejecting card credential keys.
--   - Keeps `server_confirm_online_payment()` untouched and `service_role`-only.
--   - Separates `demo_initiate_payment()` and `demo_complete_payment()` cleanly
--     from live payment confirmation and updates `admin_mark_cod_collected()`
--     and `create_order_atomic()` with strict server-side checks.
-- ============================================================================

-- 1. Separate store setting for demo payment simulation (never toggles real gateway):
--    - `cod_enabled` controls placing new Demo COD orders in `create_order_atomic()`.
--    - `demo_payments_enabled` controls online simulated methods (`bkash`, `nagad`, `rocket`, `visa`, `mastercard`).
--    - Existing delivered Demo COD orders can still be marked collected by authorized admins via
--      `admin_mark_cod_collected()` independently of checkout toggles.
--    - Real online payment processing remains permanently disabled (`online_payment_enabled = false`).
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS demo_payments_enabled boolean NOT NULL DEFAULT true;

UPDATE public.store_settings
SET demo_payments_enabled = true
WHERE key = 'default'
  AND demo_payments_enabled IS DISTINCT FROM true;

-- 2. Collision-free DEMO transaction reference sequence & internal generator
CREATE SEQUENCE IF NOT EXISTS public.demo_payment_tx_seq START 1;

CREATE OR REPLACE FUNCTION public.generate_demo_payment_ref(p_channel text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq bigint;
  v_prefix text := upper(regexp_replace(coalesce(p_channel, 'DEMO'), '[^a-zA-Z0-9]', '', 'g'));
BEGIN
  IF v_prefix = '' THEN
    v_prefix := 'DEMO';
  END IF;
  v_seq := nextval('public.demo_payment_tx_seq');
  RETURN 'DEMO-' || v_prefix || '-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.generate_demo_payment_ref(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.demo_payment_tx_seq FROM PUBLIC, anon, authenticated;

-- 3. Extend existing `orders` & `payments` safely (reuse existing canonical tables)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_channel text NOT NULL DEFAULT 'cod',
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

UPDATE public.orders
SET payment_channel = CASE WHEN payment_method = 'cod' THEN 'cod' ELSE 'visa' END
WHERE payment_method = 'online'
  AND payment_channel = 'cod';

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS chk_orders_payment_channel,
  ADD CONSTRAINT chk_orders_payment_channel CHECK (
    payment_channel IN ('cod', 'bkash', 'nagad', 'rocket', 'visa', 'mastercard')
  ),
  DROP CONSTRAINT IF EXISTS chk_orders_payment_method_channel,
  ADD CONSTRAINT chk_orders_payment_method_channel CHECK (
    (payment_method = 'cod' AND payment_channel = 'cod')
    OR (payment_method = 'online' AND payment_channel IN ('bkash', 'nagad', 'rocket', 'visa', 'mastercard'))
  );

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS payment_channel text NOT NULL DEFAULT 'cod',
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS collected_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS collected_at timestamptz,
  ADD COLUMN IF NOT EXISTS collection_note text NOT NULL DEFAULT '';

UPDATE public.payments
SET payment_channel = CASE WHEN method = 'cod' THEN 'cod' ELSE 'visa' END
WHERE method = 'online'
  AND payment_channel = 'cod';

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS chk_payments_channel,
  ADD CONSTRAINT chk_payments_channel CHECK (
    payment_channel IN ('cod', 'bkash', 'nagad', 'rocket', 'visa', 'mastercard')
  ),
  DROP CONSTRAINT IF EXISTS chk_payments_method_channel,
  ADD CONSTRAINT chk_payments_method_channel CHECK (
    (method = 'cod' AND payment_channel = 'cod')
    OR (method = 'online' AND payment_channel IN ('bkash', 'nagad', 'rocket', 'visa', 'mastercard'))
  );

-- 4. Append-Only Payment Transaction Ledger (COD collection history + demo attempts)
--    All foreign keys intentionally use ON DELETE RESTRICT so neither parent order/payment
--    deletion nor profile/actor deletion can conflict with the BEFORE UPDATE OR DELETE
--    immutability trigger (`trg_payment_transactions_immutable`). Deactivate users softly
--    via `profiles.is_active = false` and cancel orders via status transitions.
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(trim(idempotency_key)) >= 8),
  transaction_ref text NOT NULL CHECK (char_length(trim(transaction_ref)) >= 8),
  payment_method public.payment_method NOT NULL,
  payment_channel text NOT NULL CHECK (
    payment_channel IN ('cod', 'bkash', 'nagad', 'rocket', 'visa', 'mastercard')
  ),
  event_type text NOT NULL CHECK (
    event_type IN ('cod_pending', 'cod_collected', 'initiated', 'succeeded', 'failed', 'cancelled')
  ),
  status public.payment_status NOT NULL,
  currency char(3) NOT NULL CHECK (currency IN ('BDT', 'USD')),
  amount_minor integer NOT NULL CHECK (amount_minor >= 0),
  is_demo boolean NOT NULL DEFAULT true,
  simulation_notice text NOT NULL DEFAULT 'Simulation Mode — No Real Money Transferred.',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_payment_transactions_demo_ref CHECK (
    is_demo = false OR transaction_ref LIKE 'DEMO-%'
  ),
  CONSTRAINT chk_payment_transactions_no_card_secrets CHECK (
    NOT (
      metadata ?| ARRAY[
        'card_number', 'cardNumber', 'pan', 'cvv', 'cvc', 'expiry',
        'exp_month', 'exp_year', 'pin', 'mpin', 'otp'
      ]
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_ref
  ON public.payment_transactions (transaction_ref, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_ref_initiated
  ON public.payment_transactions (transaction_ref)
  WHERE event_type = 'initiated';

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_ref_terminal
  ON public.payment_transactions (transaction_ref)
  WHERE event_type IN ('succeeded', 'failed', 'cancelled');

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_cod_pending
  ON public.payment_transactions (payment_id)
  WHERE event_type = 'cod_pending';

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_cod_collected
  ON public.payment_transactions (payment_id)
  WHERE event_type = 'cod_collected';

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_one_success_per_order
  ON public.payment_transactions (order_id)
  WHERE event_type = 'succeeded';

CREATE INDEX IF NOT EXISTS idx_payment_tx_order_created
  ON public.payment_transactions (order_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_payment_tx_payment_created
  ON public.payment_transactions (payment_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_payment_tx_user_created
  ON public.payment_transactions (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_payment_transaction_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'payment_transactions records are strictly append-only and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_transactions_immutable ON public.payment_transactions;
CREATE TRIGGER trg_payment_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.payment_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_payment_transaction_mutation();

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_transactions_select_own_or_admin ON public.payment_transactions;
CREATE POLICY payment_transactions_select_own_or_admin
  ON public.payment_transactions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

REVOKE ALL ON TABLE public.payment_transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payment_transactions TO authenticated;

-- 5. Update `create_order_atomic` cleanly (drops 010 7-arg signature to prevent overload conflicts,
--    preserves exact leading 7 parameters/defaults + adds demo payment channel & mode validation).
DROP FUNCTION IF EXISTS public.create_order_atomic(
  uuid, public.payment_method, text, uuid, char, text, jsonb
);

CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_address_id uuid,
  p_payment_method public.payment_method,
  p_idempotency_key text,
  p_shipping_method_id uuid DEFAULT NULL,
  p_requested_currency char(3) DEFAULT NULL,
  p_customer_note text DEFAULT NULL,
  p_items jsonb DEFAULT NULL,
  p_payment_channel text DEFAULT NULL,
  p_is_demo boolean DEFAULT true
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
  v_existing_payment public.payments%ROWTYPE;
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
  v_channel text;
  v_is_demo boolean := true;
  v_cod_tx_ref text;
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

  IF p_is_demo IS NOT TRUE THEN
    RAISE EXCEPTION 'Non-demo payments are permanently disabled. AromaByte operates strictly in Demo Mode (no real money transferred).';
  END IF;

  -- Idempotency replay check
  SELECT * INTO v_existing_order
  FROM public.orders
  WHERE user_id = v_user_id
    AND idempotency_key = trim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_order.is_demo IS NOT TRUE THEN
      RAISE EXCEPTION 'Non-demo orders cannot be replayed through demo checkout.';
    END IF;

    SELECT * INTO v_existing_payment
    FROM public.payments
    WHERE order_id = v_existing_order.id
    ORDER BY created_at DESC
    LIMIT 1;

    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'order_id', v_existing_order.id,
      'order_number', v_existing_order.order_number,
      'payment_id', v_existing_payment.id,
      'transaction_ref', v_existing_payment.provider_reference,
      'status', v_existing_order.status,
      'payment_method', v_existing_order.payment_method,
      'payment_channel', v_existing_order.payment_channel,
      'payment_status', v_existing_order.payment_status,
      'currency', v_existing_order.currency,
      'total_minor', v_existing_order.total_minor,
      'is_demo', true,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE key = 'default'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store configuration not found.';
  END IF;

  -- Validate requested payment method & channel cleanly (strictly simulation-only)
  IF p_payment_method = 'cod' THEN
    IF p_payment_channel IS NOT NULL AND lower(trim(p_payment_channel)) <> 'cod' THEN
      RAISE EXCEPTION 'Cash on Delivery must use payment channel "cod".';
    END IF;
    v_channel := 'cod';
    IF NOT v_settings.cod_enabled THEN
      RAISE EXCEPTION 'Cash on Delivery is currently unavailable.';
    END IF;
  ELSE
    v_channel := lower(trim(coalesce(p_payment_channel, '')));
    IF v_channel NOT IN ('bkash', 'nagad', 'rocket', 'visa', 'mastercard') THEN
      RAISE EXCEPTION 'Unsupported demo payment method "%". Supported methods: bKash, Nagad, Rocket, Visa, Mastercard.',
        coalesce(p_payment_channel, '');
    END IF;

    IF NOT v_settings.demo_payments_enabled THEN
      RAISE EXCEPTION 'Demo payment simulation is currently disabled.';
    END IF;
  END IF;

  -- Authoritative destination country/city read strictly from user's verified address row
  SELECT * INTO v_address
  FROM public.addresses
  WHERE id = p_address_id AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shipping address not found or unauthorized.';
  END IF;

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

  -- Enforce approved Bangladesh (BDT) vs International (USD) payment eligibility server-side
  IF upper(v_address.country_code) = 'BD' AND v_order_currency = 'BDT' THEN
    IF v_channel NOT IN ('cod', 'bkash', 'nagad', 'rocket', 'visa', 'mastercard') THEN
      RAISE EXCEPTION 'Payment channel "%" is unavailable for Bangladesh orders.', v_channel;
    END IF;
  ELSE
    IF p_payment_method = 'cod' OR v_channel IN ('cod', 'bkash', 'nagad', 'rocket') THEN
      RAISE EXCEPTION 'COD, bKash, Nagad, and Rocket are only available for Bangladesh (BDT) orders.';
    END IF;
    IF v_channel NOT IN ('visa', 'mastercard') THEN
      RAISE EXCEPTION 'Only Visa and Mastercard demo methods are supported for international USD orders.';
    END IF;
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

  -- Lock products in deterministic UUID order (deadlock-free)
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
    v_payment_provider := 'cod_demo';
  ELSE
    v_initial_order_status := 'pending_payment';
    v_initial_payment_status := 'pending';
    v_payment_provider := v_channel || '_demo';
  END IF;

  INSERT INTO public.orders (
    order_number,
    user_id,
    idempotency_key,
    status,
    payment_method,
    payment_channel,
    payment_status,
    is_demo,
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
    v_channel,
    v_initial_payment_status,
    v_is_demo,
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

  IF p_payment_method = 'cod' THEN
    v_cod_tx_ref := public.generate_demo_payment_ref('cod');
  END IF;

  INSERT INTO public.payments (
    order_id,
    user_id,
    idempotency_key,
    method,
    payment_channel,
    provider,
    provider_reference,
    status,
    is_demo,
    currency,
    amount_minor,
    provider_payload
  )
  VALUES (
    v_order_id,
    v_user_id,
    trim(p_idempotency_key) || ':payment',
    p_payment_method,
    v_channel,
    v_payment_provider,
    v_cod_tx_ref,
    v_initial_payment_status,
    v_is_demo,
    v_order_currency,
    (v_pricing ->> 'total_minor')::integer,
    jsonb_build_object(
      'demo', v_is_demo,
      'channel', v_channel,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    )
  )
  RETURNING id INTO v_payment_id;

  IF p_payment_method = 'cod' THEN
    INSERT INTO public.payment_transactions (
      payment_id,
      order_id,
      user_id,
      actor_id,
      idempotency_key,
      transaction_ref,
      payment_method,
      payment_channel,
      event_type,
      status,
      currency,
      amount_minor,
      is_demo,
      metadata
    )
    VALUES (
      v_payment_id,
      v_order_id,
      v_user_id,
      v_user_id,
      trim(p_idempotency_key) || ':tx:cod_pending',
      v_cod_tx_ref,
      'cod',
      'cod',
      'cod_pending',
      'unpaid',
      v_order_currency,
      (v_pricing ->> 'total_minor')::integer,
      true,
      jsonb_build_object(
        'channel', 'cod',
        'stage', 'uncollected_demo_cod',
        'method_label', 'Cash on Delivery (COD) — Demo'
      )
    );
  END IF;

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
      THEN 'Demo COD order confirmed (' || (v_shipping_quote ->> 'method_name') || '; pending collection — Simulation Mode).'
      ELSE 'Demo order created (' || v_order_currency || ', channel: ' || v_channel || '); awaiting simulated payment confirmation.'
    END
  );

  INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
  VALUES (
    v_user_id,
    v_order_id,
    'order_created',
    'Order ' || v_order_number || ' placed',
    CASE WHEN p_payment_method = 'cod'
      THEN 'Demo COD order confirmed (payment uncollected). Simulation Mode — No Real Money Transferred.'
      ELSE 'Demo order created awaiting simulated payment (' || upper(v_channel) || '). Simulation Mode — No Real Money Transferred.'
    END,
    'orders.html#order/' || v_order_number
  );

  DELETE FROM public.cart_items WHERE user_id = v_user_id;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_id', v_payment_id,
    'transaction_ref', v_cod_tx_ref,
    'status', v_initial_order_status,
    'payment_method', p_payment_method,
    'payment_channel', v_channel,
    'payment_status', v_initial_payment_status,
    'is_demo', v_is_demo,
    'currency', v_order_currency,
    'exchange_rate_bdt_per_usd', v_bdt_per_usd,
    'subtotal_minor', v_subtotal_minor,
    'tax_minor', (v_pricing ->> 'tax_minor')::integer,
    'shipping_minor', (v_pricing ->> 'shipping_minor')::integer,
    'total_minor', (v_pricing ->> 'total_minor')::integer,
    'shipping_zone', v_shipping_quote ->> 'zone_name',
    'shipping_method', v_shipping_quote ->> 'method_name',
    'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
  );
END;
$$;

-- 6. Demo-Only Payment Initiation RPC (separated completely from `server_confirm_online_payment`)
CREATE OR REPLACE FUNCTION public.demo_initiate_payment(
  p_order_id uuid,
  p_payment_channel text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_settings public.store_settings%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_existing_tx public.payment_transactions%ROWTYPE;
  v_channel text;
  v_country text;
  v_tx_ref text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to initiate demo payment.';
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'A valid idempotency_key (minimum 8 characters) is required.';
  END IF;

  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE key = 'default'
  LIMIT 1;

  IF NOT FOUND OR NOT v_settings.demo_payments_enabled THEN
    RAISE EXCEPTION 'Demo payment simulation is currently disabled.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or unauthorized.';
  END IF;

  IF v_order.is_demo IS NOT TRUE THEN
    RAISE EXCEPTION 'Demo payment initiation cannot operate on non-demo orders.';
  END IF;

  IF v_order.payment_method <> 'online' THEN
    RAISE EXCEPTION 'Cash on Delivery orders cannot use online demo payment initiation.';
  END IF;

  -- Replay check after order ownership verification
  SELECT * INTO v_existing_tx
  FROM public.payment_transactions
  WHERE order_id = p_order_id
    AND user_id = v_user_id
    AND idempotency_key = trim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'transaction_id', v_existing_tx.id,
      'order_id', v_existing_tx.order_id,
      'order_number', v_order.order_number,
      'payment_id', v_existing_tx.payment_id,
      'transaction_ref', v_existing_tx.transaction_ref,
      'payment_channel', v_existing_tx.payment_channel,
      'status', v_existing_tx.status,
      'currency', v_existing_tx.currency,
      'amount_minor', v_existing_tx.amount_minor,
      'is_demo', true,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    );
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id AND user_id = v_user_id
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND OR v_payment.is_demo IS NOT TRUE THEN
    RAISE EXCEPTION 'Demo payment record not found.';
  END IF;

  IF v_order.status <> 'pending_payment' OR v_payment.status NOT IN ('pending', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'Order is not eligible for payment initiation (status: %, payment: %).',
      v_order.status, v_payment.status;
  END IF;

  v_channel := lower(trim(coalesce(NULLIF(p_payment_channel, ''), v_order.payment_channel)));
  IF v_channel NOT IN ('bkash', 'nagad', 'rocket', 'visa', 'mastercard') THEN
    RAISE EXCEPTION 'Unsupported demo payment method "%".', v_channel;
  END IF;

  v_country := upper(coalesce(v_order.shipping_address_snapshot ->> 'country_code', 'BD'));
  IF (v_country <> 'BD' OR v_order.currency <> 'BDT') AND v_channel IN ('bkash', 'nagad', 'rocket') THEN
    RAISE EXCEPTION 'bKash, Nagad, and Rocket are only available for domestic Bangladesh (BDT) orders.';
  END IF;

  v_tx_ref := public.generate_demo_payment_ref(v_channel);

  INSERT INTO public.payment_transactions (
    payment_id,
    order_id,
    user_id,
    actor_id,
    idempotency_key,
    transaction_ref,
    payment_method,
    payment_channel,
    event_type,
    status,
    currency,
    amount_minor,
    is_demo,
    metadata
  )
  VALUES (
    v_payment.id,
    v_order.id,
    v_user_id,
    v_user_id,
    trim(p_idempotency_key),
    v_tx_ref,
    'online',
    v_channel,
    'initiated',
    'pending',
    v_order.currency,
    v_order.total_minor,
    true,
    jsonb_build_object(
      'channel', v_channel,
      'order_number', v_order.order_number,
      'demo', true
    )
  );

  UPDATE public.payments
  SET
    payment_channel = v_channel,
    provider = v_channel || '_demo',
    provider_reference = v_tx_ref,
    status = 'pending',
    provider_payload = jsonb_build_object(
      'demo', true,
      'channel', v_channel,
      'initiated_ref', v_tx_ref,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    )
  WHERE id = v_payment.id;

  UPDATE public.orders
  SET
    payment_channel = v_channel,
    payment_status = 'pending'
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'payment_id', v_payment.id,
    'transaction_ref', v_tx_ref,
    'payment_channel', v_channel,
    'status', 'pending',
    'currency', v_order.currency,
    'amount_minor', v_order.total_minor,
    'is_demo', true,
    'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
  );
END;
$$;

-- 7. Demo-Only Payment Completion RPC (handles succeeded / failed / cancelled safely)
CREATE OR REPLACE FUNCTION public.demo_complete_payment(
  p_order_id uuid,
  p_transaction_ref text,
  p_outcome text,
  p_idempotency_key text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_settings public.store_settings%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_existing_tx public.payment_transactions%ROWTYPE;
  v_initiated_tx public.payment_transactions%ROWTYPE;
  v_finalized_tx public.payment_transactions%ROWTYPE;
  v_clean_ref text := trim(coalesce(p_transaction_ref, ''));
  v_clean_outcome text := lower(trim(coalesce(p_outcome, '')));
  v_clean_note text := left(coalesce(trim(p_note), ''), 200);
  v_next_payment_status public.payment_status;
  v_next_order_status public.order_status;
  v_paid_at timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to complete demo payment.';
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'A valid idempotency_key (minimum 8 characters) is required.';
  END IF;

  IF v_clean_ref NOT LIKE 'DEMO-%' OR char_length(v_clean_ref) < 8 THEN
    RAISE EXCEPTION 'A valid server-issued DEMO transaction reference is required.';
  END IF;

  IF v_clean_outcome NOT IN ('succeeded', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'Unsupported demo payment outcome "%".', p_outcome;
  END IF;

  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE key = 'default'
  LIMIT 1;

  IF NOT FOUND OR NOT v_settings.demo_payments_enabled THEN
    RAISE EXCEPTION 'Demo payment simulation is currently disabled.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or unauthorized.';
  END IF;

  IF v_order.is_demo IS NOT TRUE OR v_order.payment_method <> 'online' THEN
    RAISE EXCEPTION 'Only online demo orders can complete simulated online payments.';
  END IF;

  -- Idempotency replay for identical completion key
  SELECT * INTO v_existing_tx
  FROM public.payment_transactions
  WHERE order_id = p_order_id
    AND user_id = v_user_id
    AND idempotency_key = trim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_tx.transaction_ref <> v_clean_ref OR v_existing_tx.event_type <> v_clean_outcome THEN
      RAISE EXCEPTION 'Idempotency key has already been bound to a different demo payment transaction or outcome.';
    END IF;

    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'already_paid', v_order.payment_status = 'paid',
      'order_id', v_order.id,
      'order_number', v_order.order_number,
      'payment_id', v_existing_tx.payment_id,
      'transaction_ref', v_existing_tx.transaction_ref,
      'payment_channel', v_existing_tx.payment_channel,
      'outcome', v_existing_tx.event_type,
      'payment_status', v_order.payment_status,
      'order_status', v_order.status,
      'currency', v_existing_tx.currency,
      'amount_minor', v_existing_tx.amount_minor,
      'created_at', v_existing_tx.created_at,
      'is_demo', true,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    );
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id AND user_id = v_user_id
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND OR v_payment.is_demo IS NOT TRUE THEN
    RAISE EXCEPTION 'Demo payment record not found.';
  END IF;

  -- Prevent duplicate settlement if order/payment is already paid
  IF v_payment.status = 'paid' OR v_order.payment_status = 'paid' THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'already_paid', true,
      'order_id', v_order.id,
      'order_number', v_order.order_number,
      'payment_id', v_payment.id,
      'transaction_ref', v_payment.provider_reference,
      'payment_channel', v_payment.payment_channel,
      'outcome', 'succeeded',
      'payment_status', 'paid',
      'order_status', v_order.status,
      'currency', v_payment.currency,
      'amount_minor', v_payment.amount_minor,
      'paid_at', v_payment.paid_at,
      'is_demo', true,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    );
  END IF;

  IF v_order.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'Order in status "%" cannot process payment.', v_order.status;
  END IF;

  -- Prevent completion without an active pending attempt and reject superseded/stale references
  IF v_payment.status <> 'pending' THEN
    RAISE EXCEPTION 'Payment is currently in status "%" — initiate a retry before completing payment.', v_payment.status;
  END IF;

  IF v_payment.provider_reference IS NULL OR v_payment.provider_reference <> v_clean_ref THEN
    RAISE EXCEPTION 'Stale or mismatched transaction reference "%". Active payment attempt is "%".',
      v_clean_ref, coalesce(v_payment.provider_reference, 'none');
  END IF;

  -- Require matching server-initiated DEMO transaction record (never trust browser URL redirects alone)
  SELECT * INTO v_initiated_tx
  FROM public.payment_transactions
  WHERE order_id = p_order_id
    AND user_id = v_user_id
    AND transaction_ref = v_clean_ref
    AND event_type = 'initiated'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Initiated demo transaction "%" was not found for this order.', v_clean_ref;
  END IF;

  IF v_initiated_tx.payment_channel <> v_payment.payment_channel THEN
    RAISE EXCEPTION 'Transaction reference channel "%" does not match active channel "%".',
      v_initiated_tx.payment_channel, v_payment.payment_channel;
  END IF;

  IF v_initiated_tx.amount_minor <> v_order.total_minor OR v_initiated_tx.currency <> v_order.currency THEN
    RAISE EXCEPTION 'Transaction amount/currency mismatch against authoritative server order total.';
  END IF;

  -- Prevent reusing a transaction reference that already resolved
  SELECT * INTO v_finalized_tx
  FROM public.payment_transactions
  WHERE order_id = p_order_id
    AND transaction_ref = v_clean_ref
    AND event_type IN ('succeeded', 'failed', 'cancelled')
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Transaction reference "%" has already been finalized with outcome "%". Start a new attempt.',
      v_clean_ref, v_finalized_tx.event_type;
  END IF;

  IF v_clean_outcome = 'succeeded' THEN
    v_next_payment_status := 'paid';
    v_next_order_status := 'confirmed';
    v_paid_at := now();
  ELSIF v_clean_outcome = 'failed' THEN
    v_next_payment_status := 'failed';
    v_next_order_status := 'pending_payment';
    v_paid_at := NULL;
  ELSE
    v_next_payment_status := 'cancelled';
    v_next_order_status := 'pending_payment';
    v_paid_at := NULL;
  END IF;

  INSERT INTO public.payment_transactions (
    payment_id,
    order_id,
    user_id,
    actor_id,
    idempotency_key,
    transaction_ref,
    payment_method,
    payment_channel,
    event_type,
    status,
    currency,
    amount_minor,
    is_demo,
    metadata
  )
  VALUES (
    v_payment.id,
    v_order.id,
    v_user_id,
    v_user_id,
    trim(p_idempotency_key),
    v_clean_ref,
    'online',
    v_initiated_tx.payment_channel,
    v_clean_outcome,
    v_next_payment_status,
    v_order.currency,
    v_order.total_minor,
    true,
    jsonb_build_object(
      'channel', v_initiated_tx.payment_channel,
      'demo', true,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.',
      'note', v_clean_note
    )
  );

  UPDATE public.payments
  SET
    payment_channel = v_initiated_tx.payment_channel,
    provider = v_initiated_tx.payment_channel || '_demo',
    provider_reference = v_clean_ref,
    status = v_next_payment_status,
    paid_at = coalesce(v_paid_at, paid_at),
    provider_payload = jsonb_build_object(
      'demo', true,
      'channel', v_initiated_tx.payment_channel,
      'transaction_ref', v_clean_ref,
      'outcome', v_clean_outcome,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.',
      'note', v_clean_note
    )
  WHERE id = v_payment.id;

  UPDATE public.orders
  SET
    payment_channel = v_initiated_tx.payment_channel,
    payment_status = v_next_payment_status,
    status = v_next_order_status
  WHERE id = v_order.id;

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, note)
  VALUES (
    v_order.id,
    v_order.status,
    v_next_order_status,
    v_user_id,
    CASE v_clean_outcome
      WHEN 'succeeded' THEN
        'Simulated ' || upper(v_initiated_tx.payment_channel) || ' payment succeeded (' || v_clean_ref || '). Simulation Mode — No Real Money Transferred.'
      WHEN 'failed' THEN
        'Simulated ' || upper(v_initiated_tx.payment_channel) || ' payment failed (' || v_clean_ref || '); order awaits payment retry.'
      ELSE
        'Simulated ' || upper(v_initiated_tx.payment_channel) || ' payment cancelled by user (' || v_clean_ref || '); order awaits payment retry or cancellation.'
    END
  );

  IF v_clean_outcome = 'succeeded' THEN
    INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
    VALUES (
      v_user_id,
      v_order.id,
      'payment_demo_succeeded',
      'Demo payment recorded for ' || v_order.order_number,
      'Simulated ' || upper(v_initiated_tx.payment_channel) || ' payment (' || v_clean_ref || ') succeeded. Simulation Mode — No Real Money Transferred.',
      'orders.html#order/' || v_order.order_number
    );
  END IF;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'already_paid', false,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'payment_id', v_payment.id,
    'transaction_ref', v_clean_ref,
    'payment_channel', v_initiated_tx.payment_channel,
    'outcome', v_clean_outcome,
    'payment_status', v_next_payment_status,
    'order_status', v_next_order_status,
    'currency', v_order.currency,
    'amount_minor', v_order.total_minor,
    'paid_at', v_paid_at,
    'is_demo', true,
    'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
  );
END;
$$;

-- 8. Update `admin_mark_cod_collected` (exact same 2-arg signature) so COD collection
--    generates a DEMO-COD-* ref, appends `cod_collected` into `payment_transactions`,
--    enforces idempotency, and records admin audit trail.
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
  v_payment public.payments%ROWTYPE;
  v_cod_ref text;
  v_clean_note text := left(coalesce(trim(p_note), ''), 300);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin authorization required.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.is_demo IS NOT TRUE THEN
    RAISE EXCEPTION 'Forbidden: non-demo or legacy orders cannot use simulated COD collection.';
  END IF;

  IF v_order.payment_method <> 'cod' OR v_order.payment_channel <> 'cod' THEN
    RAISE EXCEPTION 'Only Cash on Delivery orders can use COD collection confirmation.';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id AND method = 'cod'
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'COD payment record not found for this order.';
  END IF;

  IF v_payment.is_demo IS NOT TRUE OR v_payment.payment_channel <> 'cod' THEN
    RAISE EXCEPTION 'Forbidden: non-demo or legacy COD payment records cannot use simulated COD collection.';
  END IF;

  IF v_order.status <> 'delivered' THEN
    RAISE EXCEPTION 'Simulated COD collection requires order to be in "delivered" status first.';
  END IF;

  IF v_order.payment_status = 'paid' AND v_payment.status = 'paid' THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'order_id', p_order_id,
      'order_number', v_order.order_number,
      'payment_id', v_payment.id,
      'payment_status', 'paid',
      'transaction_ref', v_payment.provider_reference,
      'collected_at', v_payment.collected_at,
      'is_demo', true,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    );
  END IF;

  IF v_payment.status NOT IN ('unpaid', 'pending') THEN
    RAISE EXCEPTION 'COD payment in status "%" cannot be marked collected.', v_payment.status;
  END IF;

  v_cod_ref := public.generate_demo_payment_ref('codcol');

  UPDATE public.payments
  SET
    status = 'paid',
    provider = 'cod_demo',
    provider_reference = v_cod_ref,
    paid_at = coalesce(paid_at, now()),
    collected_by = v_actor_id,
    collected_at = now(),
    collection_note = v_clean_note,
    provider_payload = coalesce(provider_payload, '{}'::jsonb) || jsonb_build_object(
      'demo', true,
      'demo_cod_collected', true,
      'collection_ref', v_cod_ref,
      'collected_by', v_actor_id,
      'collected_at', now(),
      'note', v_clean_note,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    )
  WHERE id = v_payment.id;

  UPDATE public.orders
  SET payment_status = 'paid'
  WHERE id = p_order_id;

  INSERT INTO public.payment_transactions (
    payment_id,
    order_id,
    user_id,
    actor_id,
    idempotency_key,
    transaction_ref,
    payment_method,
    payment_channel,
    event_type,
    status,
    currency,
    amount_minor,
    is_demo,
    metadata
  )
  VALUES (
    v_payment.id,
    p_order_id,
    v_order.user_id,
    v_actor_id,
    'cod_collected:' || v_payment.id::text,
    v_cod_ref,
    'cod',
    'cod',
    'cod_collected',
    'paid',
    v_order.currency,
    v_order.total_minor,
    true,
    jsonb_build_object(
      'channel', 'cod',
      'demo', true,
      'collected_by', v_actor_id,
      'note', v_clean_note,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    )
  );

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, note)
  VALUES (
    p_order_id,
    v_order.status,
    v_order.status,
    v_actor_id,
    'Simulated COD marked collected (' || v_cod_ref || '). Simulation Mode — No Real Money Transferred.'
  );

  INSERT INTO public.notifications (user_id, order_id, type, title, message, link_path)
  VALUES (
    v_order.user_id,
    p_order_id,
    'cod_demo_collected',
    'Simulated COD recorded for ' || v_order.order_number,
    'Admin marked simulated COD payment collected (' || v_cod_ref || '). Simulation Mode — No Real Money Transferred.',
    'orders.html#order/' || v_order.order_number
  );

  PERFORM public.record_admin_audit(
    v_actor_id,
    'payment.demo_cod_collected',
    'orders',
    p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status),
    jsonb_build_object(
      'payment_status', 'paid',
      'transaction_ref', v_cod_ref,
      'is_demo', true,
      'note', v_clean_note
    ),
    jsonb_build_object(
      'channel', 'cod',
      'demo', true,
      'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
    )
  );

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'payment_id', v_payment.id,
    'payment_status', 'paid',
    'transaction_ref', v_cod_ref,
    'is_demo', true,
    'simulation_notice', 'Simulation Mode — No Real Money Transferred.'
  );
END;
$$;

-- 9. Explicit RPC Privilege Matrix (preserving `server_confirm_online_payment` as `service_role`-only)
REVOKE ALL ON FUNCTION public.create_order_atomic(
  uuid, public.payment_method, text, uuid, char, text, jsonb, text, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(
  uuid, public.payment_method, text, uuid, char, text, jsonb, text, boolean
) TO authenticated;

REVOKE ALL ON FUNCTION public.demo_initiate_payment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demo_initiate_payment(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.demo_complete_payment(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demo_complete_payment(uuid, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_mark_cod_collected(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_cod_collected(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.prevent_payment_transaction_mutation() FROM PUBLIC, anon, authenticated;
