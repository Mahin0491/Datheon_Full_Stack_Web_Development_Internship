# AromaByte Migration 012 — Pre-Execution Audit & Rollback Specification

**Target Project:** `aromabyte-dev` (`ref: ddomvruuubowwroiscwf`, Region: `ap-southeast-2`, PostgreSQL `17.12.0.002`)  
**Migration File:** [`supabase/migrations/20261129150000_demo_multipayments.sql`](file:///E:/DATHEON%20InternShip/Datheon_Full_Stack_Web_Development_Internship/Task-4-Ecommerce/supabase/migrations/20261129150000_demo_multipayments.sql)  
**Verified Local SHA-256:** `0F50573DDAC131421BE1BDBBB97663145242237B815263C4258A786287C1BCDC`  
**Execution Status:** **PENDING (NOT APPLIED REMOTELY)** — Requires Checkpoints 1–3 (`PostgreSQL 17.12` install -> External Backup + Disposable Restore Validation -> Explicit Approval to run `db push`).

---

## 1. Static Security & Compatibility Audit Report

- **Additive Design Preserving Migrations 001–011:** All core tables, enums, RLS policies, currency helpers, shipping tables, and audit functions from `001–011` remain intact. None of `001–011` or `seed/001–002` are modified.
- **Strict Real-Money Gateway Lockout:** `store_settings.online_payment_enabled` remains untouched (`false` remotely). `create_order_atomic()` rejects `p_is_demo IS NOT TRUE` and does **not** alter `online_payment_enabled` or `online_payment_mode`. `server_confirm_online_payment(uuid, text, text, integer, jsonb)` remains untouched and restricted to `service_role`.
- **Clean Toggle Separation on `store_settings`:**
  - `cod_enabled`: governs new Demo COD checkout creation in `create_order_atomic()`.
  - `demo_payments_enabled` *(new boolean, default `true`)*: governs online simulated payment channels (`bkash`, `nagad`, `rocket`, `visa`, `mastercard`) in `create_order_atomic()`, `demo_initiate_payment()`, and `demo_complete_payment()`.
  - `admin_mark_cod_collected()`: operates independently of checkout toggles so admins can still record COD collection for existing delivered Demo COD orders even if COD checkout is later paused.
- **No Sensitive Card/Wallet Secrets Stored:** `public.payment_transactions` enforces `chk_payment_transactions_no_card_secrets` blocking `metadata` JSON keys: `card_number`, `cardNumber`, `pan`, `cvv`, `cvc`, `expiry`, `exp_month`, `exp_year`, `pin`, `mpin`, `otp`.
- **Demo Reference Enforcement:** `chk_payment_transactions_demo_ref` requires `is_demo = false OR transaction_ref LIKE 'DEMO-%'`. Collision-free server sequence `public.demo_payment_tx_seq` backs `public.generate_demo_payment_ref(text)`, which is revoked from `PUBLIC`, `anon`, and `authenticated`.
- **Privilege Hardening on `payment_transactions`:** Explicit `REVOKE ALL ON TABLE public.payment_transactions FROM PUBLIC, anon, authenticated;` followed by `GRANT SELECT ON TABLE public.payment_transactions TO authenticated;` plus RLS policy `payment_transactions_select_own_or_admin` (`auth.uid() = user_id OR public.is_admin()`). Direct client `INSERT`/`UPDATE`/`DELETE` is denied by both table privileges and `BEFORE UPDATE OR DELETE` immutability trigger `trg_payment_transactions_immutable`.
- **Idempotency Replay & Over-Payment Protection:** `demo_complete_payment()` checks `idempotency_key`, enforces ref/outcome consistency, sets `'already_paid', v_order.payment_status = 'paid'` accurately on replays, and returns idempotently without double-settling if `v_payment.status = 'paid' OR v_order.payment_status = 'paid'`. Partial unique indexes `uq_payment_tx_one_success_per_order`, `uq_payment_tx_ref_initiated`, `uq_payment_tx_ref_terminal`, `uq_payment_tx_cod_pending`, and `uq_payment_tx_cod_collected` prevent concurrent double-settlement.
- **Clean Overload Prevention:** Explicitly executes `DROP FUNCTION IF EXISTS public.create_order_atomic(uuid, public.payment_method, text, uuid, char, text, jsonb);` before creating the 9-argument replacement whose first 7 parameter types & defaults remain identical.
- **`SECURITY DEFINER` Search Path Safety:** Every `SECURITY DEFINER` function and trigger function in Migration `012` specifies `SET search_path = public`.

---

## 2. Dependency Inventory

| Dependency Category | Objects Referenced by Migration `012` |
|---|---|
| **Enums (`public`)** | `public.payment_method` (`cod`, `online`), `public.payment_status`, `public.order_status` |
| **Existing Tables Read/Written (`public`)** | `store_settings`, `orders`, `order_items`, `order_status_history`, `payments`, `shipments`, `addresses`, `cart_items`, `products`, `product_images`, `currency_rates`, `notifications` |
| **New Sequence & Table (`public`)** | Sequence `public.demo_payment_tx_seq`; Table `public.payment_transactions` (`ON DELETE RESTRICT` FKs to `payments(id)`, `orders(id)`, `profiles(id)`) |
| **Existing Helper Functions Called** | `public.is_admin()`, `public.convert_base_poisha_to_minor(...)`, `public.calculate_order_pricing(...)`, `public.generate_order_number()`, `public.record_admin_audit(...)` |
| **Untouched Peer Payment RPC** | `public.server_confirm_online_payment(uuid, text, text, integer, jsonb)` (`service_role` only) |
| **Frontend Callers ([`js/services/demo-payment-service.js`](file:///E:/DATHEON%20InternShip/Datheon_Full_Stack_Web_Development_Internship/Task-4-Ecommerce/js/services/demo-payment-service.js))** | Calls `create_order_atomic` (`L332`), `demo_initiate_payment` (`L369`), `demo_complete_payment` (`L412`), `admin_mark_cod_collected` (`L621`) |

> **Important FK Behavior:** All foreign keys on `public.payment_transactions` (`payment_id`, `order_id`, `user_id`, `actor_id`) intentionally specify `ON DELETE RESTRICT` so cascading deletes cannot collide with `trg_payment_transactions_immutable`. Use `profiles.is_active = false` and order status transitions rather than hard row deletion.

---

## 3. Before / After Schema Comparison

| Object | Before Migration `012` (Live `001–011`) | After Migration `012` |
|---|---|---|
| `public.store_settings` | Columns `cod_enabled`, `online_payment_enabled`, `online_payment_mode`, etc. | Adds `demo_payments_enabled boolean NOT NULL DEFAULT true` (row `key = 'default'` ensured `true`) |
| `public.orders` | Columns from `004` + multi-currency columns from `008`/`009` | Adds `payment_channel text NOT NULL DEFAULT 'cod'`, `is_demo boolean NOT NULL DEFAULT false`; backfills existing `payment_method = 'online'` rows to `payment_channel = 'visa'`; adds `chk_orders_payment_channel` & `chk_orders_payment_method_channel` |
| `public.payments` | Columns from `004` + `008` | Adds `payment_channel text NOT NULL DEFAULT 'cod'`, `is_demo boolean NOT NULL DEFAULT false`, `collected_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT`, `collected_at timestamptz`, `collection_note text NOT NULL DEFAULT ''`; backfills `method = 'online'` -> `'visa'`; adds `chk_payments_channel` & `chk_payments_method_channel` |
| `public.payment_transactions` | *(Does not exist)* | Creates append-only table with `id`, `payment_id`, `order_id`, `user_id`, `actor_id`, `idempotency_key` (`UNIQUE`), `transaction_ref`, `payment_method`, `payment_channel`, `event_type`, `status`, `currency` (`BDT`/`USD`), `amount_minor`, `is_demo`, `simulation_notice`, `metadata`, `created_at`, `updated_at`, 2 `CHECK` constraints (`chk_payment_transactions_demo_ref`, `chk_payment_transactions_no_card_secrets`), 9 indexes (5 unique partial + 4 non-unique), and `BEFORE UPDATE OR DELETE` trigger `trg_payment_transactions_immutable` |
| `public.demo_payment_tx_seq` | *(Does not exist)* | Creates sequence `START 1` for collision-free `DEMO-*` references |

---

## 4. Function Signature Comparison

| Function | Live Signature (`007` / `010`) | Post-Migration `012` Signature | Change Type |
|---|---|---|---|
| `public.create_order_atomic` | `(uuid, public.payment_method, text, uuid, char, text, jsonb)` *(7 args)* | `(uuid, public.payment_method, text, uuid, char, text, jsonb, text, boolean)` *(9 args)* | **Replaced** (`010` 7-arg dropped; leading 7 params preserved; adds `p_payment_channel DEFAULT NULL`, `p_is_demo DEFAULT true`) |
| `public.admin_mark_cod_collected` | `(uuid, text)` *(2 args)* | `(uuid, text)` *(2 args)* | **Updated in-place** (enforces `is_demo = true`, `delivered`, `DEMO-CODCOL-*` ref, `cod_collected` ledger insert, audit log) |
| `public.demo_initiate_payment` | *(None)* | `(uuid, text, text)` *(3 args)* | **New** (`SECURITY DEFINER`, creates `initiated` ledger row & `DEMO-*` ref) |
| `public.demo_complete_payment` | *(None)* | `(uuid, text, text, text, text)` *(5 args)* | **New** (`SECURITY DEFINER`, transitions `succeeded`/`failed`/`cancelled`, updates `payments`/`orders`, notifies user) |
| `public.generate_demo_payment_ref` | *(None)* | `(text)` *(1 arg)* | **New internal** (`SECURITY DEFINER`, revoked from `PUBLIC`, `anon`, `authenticated`) |
| `public.prevent_payment_transaction_mutation` | *(None)* | `()` *(trigger fn)* | **New internal** (revoked from `PUBLIC`, `anon`, `authenticated`) |
| `public.server_confirm_online_payment` | `(uuid, text, text, integer, jsonb)` | `(uuid, text, text, integer, jsonb)` | **Unchanged** (`service_role` only) |

---

## 5. RLS & Privilege Matrix

| Target Object | `PUBLIC` | `anon` | `authenticated` | `service_role` / Owner | RLS / Enforcement |
|---|---|---|---|---|---|
| `TABLE public.payment_transactions` | Revoked | Revoked | `SELECT` only | Owner / `service_role` | RLS enabled; policy `payment_transactions_select_own_or_admin` (`auth.uid() = user_id OR public.is_admin()`); trigger `trg_payment_transactions_immutable` blocks `UPDATE`/`DELETE` |
| `SEQUENCE public.demo_payment_tx_seq` | Revoked | Revoked | Revoked | Owner | Accessed solely inside `SECURITY DEFINER` `generate_demo_payment_ref()` |
| `FN generate_demo_payment_ref(text)` | Revoked | Revoked | Revoked | Owner | Internal generator only |
| `FN prevent_payment_transaction_mutation()` | Revoked | Revoked | Revoked | Owner | Trigger execution only |
| `FN create_order_atomic(9 args)` | Revoked | Revoked | `EXECUTE` | Owner / `service_role` | Enforces `auth.uid() IS NOT NULL`, `p_is_demo IS TRUE`, channel & toggle checks |
| `FN demo_initiate_payment(3 args)` | Revoked | Revoked | `EXECUTE` | Owner / `service_role` | Checks order owner = `auth.uid()`, `is_demo = true`, `demo_payments_enabled = true` |
| `FN demo_complete_payment(5 args)` | Revoked | Revoked | `EXECUTE` | Owner / `service_role` | Checks owner, `DEMO-%` ref, valid `initiated` tx, no duplicate payment |
| `FN admin_mark_cod_collected(2 args)` | Revoked | Revoked | `EXECUTE` | Owner / `service_role` | Enforces `public.is_admin()`, `is_demo = true`, `status = 'delivered'` |
| `FN server_confirm_online_payment(5 args)` | Revoked | Revoked | Revoked | `EXECUTE` (`service_role`) | Unchanged (`service_role` guard preserved from `007`) |

---

## 6. Complete Executable Rollback SQL (Restores `010` + `007` State)

> **Warning:** Read Section 7 (**Data-Loss Impact Statement**) before running schema-level rollback SQL. Whenever full point-in-time state preservation is desired, restore from your verified pre-Migration-012 PG `17.12` dump (`01_public_full.dump`) instead of running an in-place downgrade on a live database with post-012 traffic.

```sql
BEGIN;

-- 1. Drop Migration 012 new/expanded RPC signatures cleanly
DROP FUNCTION IF EXISTS public.demo_complete_payment(uuid, text, text, text, text);
DROP FUNCTION IF EXISTS public.demo_initiate_payment(uuid, text, text);
DROP FUNCTION IF EXISTS public.create_order_atomic(
  uuid, public.payment_method, text, uuid, char, text, jsonb, text, boolean
);

-- 2. Restore exact Migration 010 `create_order_atomic` (7 args) and Migration 007 `admin_mark_cod_collected` (2 args)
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

REVOKE ALL ON FUNCTION public.create_order_atomic(uuid, public.payment_method, text, uuid, char, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(uuid, public.payment_method, text, uuid, char, text, jsonb) TO authenticated;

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

REVOKE ALL ON FUNCTION public.admin_mark_cod_collected(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_cod_collected(uuid, text) TO authenticated;

-- 3. Remove append-only transaction ledger trigger, helper trigger fn, policy, and table
DROP TRIGGER IF EXISTS trg_payment_transactions_immutable ON public.payment_transactions;
DROP FUNCTION IF EXISTS public.prevent_payment_transaction_mutation();
DROP POLICY IF EXISTS payment_transactions_select_own_or_admin ON public.payment_transactions;
DROP TABLE IF EXISTS public.payment_transactions;

-- 4. Remove DEMO reference generator & sequence
DROP FUNCTION IF EXISTS public.generate_demo_payment_ref(text);
DROP SEQUENCE IF EXISTS public.demo_payment_tx_seq;

-- 5. Remove additive constraints & columns from `payments`, `orders`, and `store_settings`
ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS chk_payments_method_channel,
  DROP CONSTRAINT IF EXISTS chk_payments_channel,
  DROP COLUMN IF EXISTS collection_note,
  DROP COLUMN IF EXISTS collected_at,
  DROP COLUMN IF EXISTS collected_by,
  DROP COLUMN IF EXISTS is_demo,
  DROP COLUMN IF EXISTS payment_channel;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS chk_orders_payment_method_channel,
  DROP CONSTRAINT IF EXISTS chk_orders_payment_channel,
  DROP COLUMN IF EXISTS is_demo,
  DROP COLUMN IF EXISTS payment_channel;

ALTER TABLE public.store_settings
  DROP COLUMN IF EXISTS demo_payments_enabled;

COMMIT;
```

After running the SQL transaction above, mark Migration `20261129150000` reverted in Supabase's remote migration history table so CLI tracking stays accurate:

```powershell
npx --yes supabase migration repair --status reverted 20261129150000 --remote
```

---

## 7. Data-Loss Impact Statement

Executing the rollback SQL in Section 6 against a database that already accepted Migration `012` traffic **permanently destroys**:
1. **All rows in `public.payment_transactions`** (`initiated`, `succeeded`, `failed`, `cancelled`, `cod_pending`, `cod_collected` ledger events and metadata).
2. **`public.payments` columns:** `payment_channel`, `is_demo`, `collected_by`, `collected_at`, `collection_note` (including distinguishing which online demo wallet vs card channel was selected).
3. **`public.orders` columns:** `payment_channel`, `is_demo`.
4. **`public.store_settings.demo_payments_enabled`** flag.
5. **Frontend Impact During Downgrade:** Customer Demo Gateway (`bkash`/`nagad`/`rocket`/`visa`/`mastercard`) initiation/completion will revert to Migration `010` behavior (checkout falls back gracefully / reports `Migration 012` missing for online simulation & COD audit metadata).
6. **Zero Impact On:** Pre-012 tables (`profiles`, `categories`, `products`, `product_images`, `addresses`, `wishlists`, `cart_items`, `order_items`, `order_status_history`, `shipments`, `currencies`, `currency_rates`, `shipping_*`, `admin_audit_logs`, `notifications`) and pre-existing rows in `orders`/`payments`/`store_settings`.

---

## 8. Execution Checklist (Stop-Gated)

1. **[Checkpoint 1]** Install native `PostgreSQL.PostgreSQL.17` (`17.12-2`) client & disposable cluster binaries (`psql.exe`, `pg_dump.exe`, `pg_restore.exe`, `initdb.exe`, `pg_ctl.exe`).
2. **[Checkpoint 2]** Execute [`scripts/backup-and-validate-pg17.ps1`](file:///E:/DATHEON%20InternShip/Datheon_Full_Stack_Web_Development_Internship/Task-4-Ecommerce/scripts/backup-and-validate-pg17.ps1) against `aromabyte-dev`, outputting encrypted-ACL artifacts to `E:\Backups\aromabyte-dev\pre_m012_<timestamp>\`. Confirm `12_restore_validation_report.txt` passes with zero errors and exact row counts.
3. **[Checkpoint 3 — Explicit Push Approval]** Run:
   ```powershell
   Set-Location "E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce"
   npx --yes supabase migration list --remote
   npx --yes supabase db push --remote --include-all
   ```
   *(Review CLI prompt carefully; confirm ONLY `20261129150000_demo_multipayments.sql` is pending before confirming.)*
4. Run Section 9 post-migration SQL verification queries read-only.
5. **[Checkpoint 4–5]** Execute manual/live UI verification plan documented in [`docs/BACKUP_RESTORE_AND_HANDOVER.md`](file:///E:/DATHEON%20InternShip/Datheon_Full_Stack_Web_Development_Internship/Task-4-Ecommerce/docs/BACKUP_RESTORE_AND_HANDOVER.md).

---

## 9. Post-Migration Validation SQL (Read-Only)

```sql
-- V1. Verify schema_migrations contains 20261129150000
SELECT version, name
FROM supabase_migrations.schema_migrations
WHERE version = '20261129150000';

-- V2. Verify store_settings toggle integrity (real gateway MUST stay disabled)
SELECT key, cod_enabled, demo_payments_enabled, online_payment_enabled, online_payment_mode
FROM public.store_settings
WHERE key = 'default';

-- V3. Verify new columns on orders & payments
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'orders' AND column_name IN ('payment_channel', 'is_demo'))
    OR (table_name = 'payments' AND column_name IN ('payment_channel', 'is_demo', 'collected_by', 'collected_at', 'collection_note'))
    OR (table_name = 'payment_transactions')
  )
ORDER BY table_name, ordinal_position;

-- V4. Verify single overload & exact parameter signatures for every RPC
SELECT
  p.proname,
  count(*) OVER (PARTITION BY p.proname) AS overload_count,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer,
  p.proconfig
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN (
    'create_order_atomic',
    'demo_initiate_payment',
    'demo_complete_payment',
    'admin_mark_cod_collected',
    'generate_demo_payment_ref',
    'prevent_payment_transaction_mutation',
    'server_confirm_online_payment'
  )
ORDER BY p.proname;

-- V5. Verify privilege boundaries on payment_transactions, sequence, & RPCs
SELECT
  has_table_privilege('anon', 'public.payment_transactions', 'SELECT') AS anon_pt_sel,
  has_table_privilege('anon', 'public.payment_transactions', 'INSERT') AS anon_pt_ins,
  has_table_privilege('authenticated', 'public.payment_transactions', 'SELECT') AS auth_pt_sel,
  has_table_privilege('authenticated', 'public.payment_transactions', 'INSERT') AS auth_pt_ins,
  has_table_privilege('authenticated', 'public.payment_transactions', 'UPDATE') AS auth_pt_upd,
  has_table_privilege('authenticated', 'public.payment_transactions', 'DELETE') AS auth_pt_del,
  has_sequence_privilege('authenticated', 'public.demo_payment_tx_seq', 'USAGE') AS auth_seq_use,
  has_function_privilege('anon', 'public.demo_initiate_payment(uuid, text, text)', 'EXECUTE') AS anon_init_exec,
  has_function_privilege('authenticated', 'public.demo_initiate_payment(uuid, text, text)', 'EXECUTE') AS auth_init_exec,
  has_function_privilege('authenticated', 'public.demo_complete_payment(uuid, text, text, text, text)', 'EXECUTE') AS auth_comp_exec,
  has_function_privilege('authenticated', 'public.generate_demo_payment_ref(text)', 'EXECUTE') AS auth_genref_exec,
  has_function_privilege('authenticated', 'public.server_confirm_online_payment(uuid, text, text, integer, jsonb)', 'EXECUTE') AS auth_srv_exec;

-- V6. Verify RLS enabled & policies + immutability trigger
SELECT relname, relrowsecurity
FROM pg_class
WHERE relnamespace = 'public'::regnamespace AND relname = 'payment_transactions';

SELECT policyname, cmd, roles, qual
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'payment_transactions';

SELECT tgname, tgenabled
FROM pg_trigger
WHERE tgrelid = 'public.payment_transactions'::regclass AND NOT tgisinternal;
```

---

## 10. Expected Results per Validation Query

| Query | Expected Passing Output |
|---|---|
| **V1** | Exactly `1` row: `version = '20261129150000'`. |
| **V2** | `1` row (`key = 'default'`): `cod_enabled = true`, `demo_payments_enabled = true`, `online_payment_enabled = false`, `online_payment_mode = 'sandbox'`. |
| **V3** | `orders`: `2` rows (`payment_channel`, `is_demo`); `payments`: `5` rows (`payment_channel`, `is_demo`, `collected_by`, `collected_at`, `collection_note`); `payment_transactions`: `18` columns. |
| **V4** | `overload_count = 1` for all `7` functions; `create_order_atomic` has 9 args ending with `p_payment_channel text, p_is_demo boolean`; `server_confirm_online_payment` intact; `is_security_definer = true` with `search_path=public` (except trigger fn `is_security_definer = false` with `search_path=public`). |
| **V5** | `anon_pt_sel = false`, `anon_pt_ins = false`, `auth_pt_sel = true`, `auth_pt_ins = false`, `auth_pt_upd = false`, `auth_pt_del = false`, `auth_seq_use = false`, `anon_init_exec = false`, `auth_init_exec = true`, `auth_comp_exec = true`, `auth_genref_exec = false`, `auth_srv_exec = false`. |
| **V6** | `relrowsecurity = true`; `1` RLS policy `payment_transactions_select_own_or_admin` (`cmd = 'SELECT'`, `roles = '{authenticated}'`); `1` trigger `trg_payment_transactions_immutable` (`tgenabled = 'O'`). |
