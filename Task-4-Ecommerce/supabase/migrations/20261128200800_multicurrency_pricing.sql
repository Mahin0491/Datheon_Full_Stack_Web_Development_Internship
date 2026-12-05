-- ============================================================================
-- AromaByte Migration 008: Multi-Currency Pricing Architecture (BDT & USD)
-- Corrective update on Phase 1 baseline:
--   - Preserves existing BDT orders and immutable snapshots unchanged.
--   - Relaxes CHECK (currency = 'BDT') on transactional tables to ('BDT', 'USD').
--   - Renames transactional *_poisha columns to generic integer *_minor units
--     (poisha for BDT, cents for USD) paired with explicit currency fields.
--   - Establishes canonical BDT product base pricing + configurable exchange rates.
-- ============================================================================

-- 1. Supported currencies reference table (BDT & USD active; extensible without DDL rewrites)
CREATE TABLE IF NOT EXISTS public.currencies (
  code char(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name text NOT NULL,
  symbol text NOT NULL,
  minor_unit_name text NOT NULL,
  minor_exponent integer NOT NULL DEFAULT 2 CHECK (minor_exponent BETWEEN 0 AND 4),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_currencies_updated_at ON public.currencies;
CREATE TRIGGER trg_currencies_updated_at
  BEFORE UPDATE ON public.currencies
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.currencies (code, name, symbol, minor_unit_name, minor_exponent, is_active)
VALUES
  ('BDT', 'Bangladeshi Taka', '৳', 'poisha', 2, true),
  ('USD', 'US Dollar', '$', 'cents', 2, true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  symbol = EXCLUDED.symbol,
  minor_unit_name = EXCLUDED.minor_unit_name,
  is_active = EXCLUDED.is_active;

-- 2. Configurable Exchange Rates Table (BDT -> USD via exact base-10 numeric)
-- Example: bdt_per_usd = 120.0000 means 1.00 USD = 120.00 BDT (12,000 poisha = 100 USD cents).
CREATE TABLE IF NOT EXISTS public.currency_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  base_currency char(3) NOT NULL DEFAULT 'BDT' REFERENCES public.currencies(code),
  target_currency char(3) NOT NULL REFERENCES public.currencies(code),
  bdt_per_unit numeric(12,4) NOT NULL CHECK (bdt_per_unit > 0),
  source text NOT NULL DEFAULT 'manual_admin',
  is_active boolean NOT NULL DEFAULT true,
  effective_from timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_currency_rates_pair CHECK (base_currency = 'BDT')
);

CREATE INDEX IF NOT EXISTS idx_currency_rates_lookup
  ON public.currency_rates (base_currency, target_currency, is_active, effective_from DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_currency_rates_active_pair
  ON public.currency_rates (base_currency, target_currency)
  WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_currency_rates_updated_at ON public.currency_rates;
CREATE TRIGGER trg_currency_rates_updated_at
  BEFORE UPDATE ON public.currency_rates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_audit_currency_rates ON public.currency_rates;
CREATE TRIGGER trg_audit_currency_rates
  AFTER INSERT OR UPDATE OR DELETE ON public.currency_rates
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_admin_table_mutation();

INSERT INTO public.currency_rates (base_currency, target_currency, bdt_per_unit, source, is_active)
VALUES
  ('BDT', 'BDT', 1.0000, 'identity', true),
  ('BDT', 'USD', 120.0000, 'initial_reviewable_default', true)
ON CONFLICT (base_currency, target_currency) WHERE is_active = true DO NOTHING;

-- 3. Update store_settings: rename currency -> base_currency (BDT canonical base),
--    support BDT & USD display/checkout, and separate domestic vs international tax defaults.
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.store_settings'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%currency%'
  LOOP
    EXECUTE format('ALTER TABLE public.store_settings DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'store_settings' AND column_name = 'currency'
  ) THEN
    ALTER TABLE public.store_settings RENAME COLUMN currency TO base_currency;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'store_settings' AND column_name = 'currency_symbol'
  ) THEN
    ALTER TABLE public.store_settings RENAME COLUMN currency_symbol TO base_currency_symbol;
  END IF;
END
$$;

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS supported_currencies char(3)[] NOT NULL DEFAULT ARRAY['BDT', 'USD']::char(3)[],
  ADD COLUMN IF NOT EXISTS international_currency char(3) NOT NULL DEFAULT 'USD' REFERENCES public.currencies(code),
  ADD COLUMN IF NOT EXISTS international_tax_rate_bps integer NOT NULL DEFAULT 0 CHECK (international_tax_rate_bps BETWEEN 0 AND 10000),
  ADD COLUMN IF NOT EXISTS enforce_destination_currency boolean NOT NULL DEFAULT false;

ALTER TABLE public.store_settings
  DROP CONSTRAINT IF EXISTS chk_store_settings_base_currency,
  ADD CONSTRAINT chk_store_settings_base_currency CHECK (base_currency = 'BDT');

UPDATE public.store_settings
SET notes = 'Multi-currency enabled (BDT canonical base, USD for international). Shipping now governed by shipping_zones/shipping_rates.'
WHERE key = 'default';

-- 4. Update products: keep canonical BDT base price in poisha, rename column clearly
--    to base_price_poisha + base_currency = 'BDT', add optional USD override + shipping weight/package fields.
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.products'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%currency%'
        OR pg_get_constraintdef(oid) ILIKE '%compare_at_price%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'currency'
  ) THEN
    ALTER TABLE public.products RENAME COLUMN currency TO base_currency;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'price_poisha'
  ) THEN
    ALTER TABLE public.products RENAME COLUMN price_poisha TO base_price_poisha;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'compare_at_price_poisha'
  ) THEN
    ALTER TABLE public.products RENAME COLUMN compare_at_price_poisha TO compare_at_base_price_poisha;
  END IF;
END
$$;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS usd_override_cents integer CHECK (usd_override_cents IS NULL OR usd_override_cents >= 0),
  ADD COLUMN IF NOT EXISTS weight_grams integer NOT NULL DEFAULT 500 CHECK (weight_grams > 0),
  ADD COLUMN IF NOT EXISTS is_oversized boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shipping_class text NOT NULL DEFAULT 'standard' CHECK (shipping_class IN ('standard', 'fragile', 'heavy', 'oversized'));

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS chk_products_base_currency,
  ADD CONSTRAINT chk_products_base_currency CHECK (base_currency = 'BDT'),
  DROP CONSTRAINT IF EXISTS chk_products_compare_base_price,
  ADD CONSTRAINT chk_products_compare_base_price CHECK (
    compare_at_base_price_poisha IS NULL OR compare_at_base_price_poisha >= base_price_poisha
  );

DROP INDEX IF EXISTS idx_products_active_price;
CREATE INDEX IF NOT EXISTS idx_products_active_base_price
  ON public.products (is_active, base_price_poisha);

-- 5. Update orders, order_items, and payments:
--    Remove BDT-only CHECK, allow ('BDT', 'USD'), rename *_poisha -> *_minor,
--    and preserve exchange-rate snapshot columns without altering historical BDT rows.
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%currency%'
        OR pg_get_constraintdef(oid) ILIKE '%total_%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'subtotal_poisha') THEN
    ALTER TABLE public.orders RENAME COLUMN subtotal_poisha TO subtotal_minor;
    ALTER TABLE public.orders RENAME COLUMN tax_poisha TO tax_minor;
    ALTER TABLE public.orders RENAME COLUMN shipping_poisha TO shipping_minor;
    ALTER TABLE public.orders RENAME COLUMN discount_poisha TO discount_minor;
    ALTER TABLE public.orders RENAME COLUMN total_poisha TO total_minor;
  END IF;
END
$$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS base_currency char(3) NOT NULL DEFAULT 'BDT' CHECK (base_currency = 'BDT'),
  ADD COLUMN IF NOT EXISTS base_subtotal_poisha integer CHECK (base_subtotal_poisha IS NULL OR base_subtotal_poisha >= 0),
  ADD COLUMN IF NOT EXISTS exchange_rate_bdt_per_usd numeric(12,4) NOT NULL DEFAULT 1.0000 CHECK (exchange_rate_bdt_per_usd > 0),
  ADD COLUMN IF NOT EXISTS exchange_rate_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS total_weight_grams integer NOT NULL DEFAULT 0 CHECK (total_weight_grams >= 0);

UPDATE public.orders
SET base_subtotal_poisha = subtotal_minor
WHERE base_subtotal_poisha IS NULL AND currency = 'BDT';

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS chk_orders_currency_supported,
  ADD CONSTRAINT chk_orders_currency_supported CHECK (currency IN ('BDT', 'USD')),
  DROP CONSTRAINT IF EXISTS chk_orders_total_equation,
  ADD CONSTRAINT chk_orders_total_equation CHECK (
    total_minor >= 0
    AND total_minor = subtotal_minor + tax_minor + shipping_minor - discount_minor
  );

-- order_items: DDL rename + additive metadata does not fire BEFORE UPDATE row trigger; historical rows remain intact.
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.order_items'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%currency%'
        OR pg_get_constraintdef(oid) ILIKE '%line_total%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.order_items DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'order_items' AND column_name = 'unit_price_poisha') THEN
    ALTER TABLE public.order_items RENAME COLUMN unit_price_poisha TO unit_price_minor;
    ALTER TABLE public.order_items RENAME COLUMN line_total_poisha TO line_total_minor;
  END IF;
END
$$;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS base_unit_price_poisha integer CHECK (base_unit_price_poisha IS NULL OR base_unit_price_poisha >= 0),
  ADD COLUMN IF NOT EXISTS unit_weight_grams integer NOT NULL DEFAULT 500 CHECK (unit_weight_grams > 0);

ALTER TABLE public.order_items
  DROP CONSTRAINT IF EXISTS chk_order_items_currency_supported,
  ADD CONSTRAINT chk_order_items_currency_supported CHECK (currency IN ('BDT', 'USD')),
  DROP CONSTRAINT IF EXISTS chk_order_items_line_total,
  ADD CONSTRAINT chk_order_items_line_total CHECK (line_total_minor = unit_price_minor * quantity);

-- payments: relax currency CHECK to ('BDT', 'USD') and rename *_poisha -> *_minor
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.payments'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%currency%'
        OR pg_get_constraintdef(oid) ILIKE '%refunded_%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.payments DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'amount_poisha') THEN
    ALTER TABLE public.payments RENAME COLUMN amount_poisha TO amount_minor;
    ALTER TABLE public.payments RENAME COLUMN refunded_poisha TO refunded_minor;
  END IF;
END
$$;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS chk_payments_currency_supported,
  ADD CONSTRAINT chk_payments_currency_supported CHECK (currency IN ('BDT', 'USD')),
  DROP CONSTRAINT IF EXISTS chk_payments_refund_bounds,
  ADD CONSTRAINT chk_payments_refund_bounds CHECK (
    refunded_minor >= 0 AND refunded_minor <= amount_minor
  );
