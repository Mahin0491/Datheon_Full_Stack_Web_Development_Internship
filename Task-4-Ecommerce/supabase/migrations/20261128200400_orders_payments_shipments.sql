-- ============================================================================
-- AromaByte Migration 004: Orders, Immutable Snapshots, Shipments & Payments
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START 1;

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (char_length(trim(idempotency_key)) >= 8),
  status public.order_status NOT NULL,
  payment_method public.payment_method NOT NULL,
  payment_status public.payment_status NOT NULL,
  currency char(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  subtotal_poisha integer NOT NULL CHECK (subtotal_poisha >= 0),
  tax_rate_bps_snapshot integer NOT NULL DEFAULT 0 CHECK (tax_rate_bps_snapshot BETWEEN 0 AND 10000),
  tax_poisha integer NOT NULL CHECK (tax_poisha >= 0),
  shipping_poisha integer NOT NULL CHECK (shipping_poisha >= 0),
  discount_poisha integer NOT NULL DEFAULT 0 CHECK (discount_poisha >= 0),
  total_poisha integer NOT NULL CHECK (
    total_poisha >= 0
    AND total_poisha = subtotal_poisha + tax_poisha + shipping_poisha - discount_poisha
  ),
  shipping_address_snapshot jsonb NOT NULL,
  customer_note text DEFAULT '',
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_orders_user_idempotency UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_orders_user_created
  ON public.orders (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_status_created
  ON public.orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_payment_status
  ON public.orders (payment_status, created_at DESC);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_title_snapshot text NOT NULL CHECK (char_length(trim(product_title_snapshot)) >= 1),
  sku_snapshot text NOT NULL CHECK (char_length(trim(sku_snapshot)) >= 1),
  image_url_snapshot text,
  currency char(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  unit_price_poisha integer NOT NULL CHECK (unit_price_poisha >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  line_total_poisha integer NOT NULL CHECK (line_total_poisha = unit_price_poisha * quantity),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON public.order_items (product_id);

-- Enforce immutability of historical order line snapshots
CREATE OR REPLACE FUNCTION public.prevent_order_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'order_items snapshots are immutable once recorded.';
END;
$$;

DROP TRIGGER IF EXISTS trg_order_items_immutable ON public.order_items;
CREATE TRIGGER trg_order_items_immutable
  BEFORE UPDATE ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_order_item_mutation();

CREATE TABLE IF NOT EXISTS public.order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  from_status public.order_status,
  to_status public.order_status NOT NULL,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  note text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_time
  ON public.order_status_history (order_id, created_at ASC);

CREATE OR REPLACE FUNCTION public.prevent_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'order_status_history records are append-only.';
END;
$$;

DROP TRIGGER IF EXISTS trg_order_status_history_immutable ON public.order_status_history;
CREATE TRIGGER trg_order_status_history_immutable
  BEFORE UPDATE ON public.order_status_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_history_mutation();

CREATE TABLE IF NOT EXISTS public.shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  courier_name text DEFAULT '',
  tracking_number text DEFAULT '',
  tracking_url text CHECK (tracking_url IS NULL OR tracking_url = '' OR tracking_url ~ '^https?://'),
  status public.shipment_status NOT NULL DEFAULT 'pending',
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  shipped_at timestamptz,
  delivered_at timestamptz,
  notes text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shipments_tracking
  ON public.shipments (tracking_number)
  WHERE tracking_number IS NOT NULL AND tracking_number <> '';

CREATE INDEX IF NOT EXISTS idx_shipments_status ON public.shipments (status);

DROP TRIGGER IF EXISTS trg_shipments_updated_at ON public.shipments;
CREATE TRIGGER trg_shipments_updated_at
  BEFORE UPDATE ON public.shipments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(trim(idempotency_key)) >= 8),
  method public.payment_method NOT NULL,
  provider text NOT NULL DEFAULT 'cod',
  provider_reference text,
  status public.payment_status NOT NULL,
  currency char(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  amount_poisha integer NOT NULL CHECK (amount_poisha >= 0),
  refunded_poisha integer NOT NULL DEFAULT 0 CHECK (
    refunded_poisha >= 0 AND refunded_poisha <= amount_poisha
  ),
  refund_reason text,
  provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments (order_id);
CREATE INDEX IF NOT EXISTS idx_payments_user ON public.payments (user_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments (status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_provider_ref
  ON public.payments (provider, provider_reference)
  WHERE provider_reference IS NOT NULL;

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
