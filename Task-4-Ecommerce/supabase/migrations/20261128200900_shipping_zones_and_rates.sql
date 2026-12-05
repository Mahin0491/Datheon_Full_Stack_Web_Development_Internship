-- ============================================================================
-- AromaByte Migration 009: Domestic & International Shipping Zones, Methods & Rates
-- Supports:
--   - Domestic Bangladesh zones (e.g., Dhaka Metro, Nationwide Outside Dhaka)
--   - International air shipping zones mapped by destination country
--   - Domestic delivery, International Standard Air, International Express Air
--   - Weight-based + package/oversized + handling fee shipping calculation
--   - Currency-specific rates (BDT / USD) and delivery estimates
--   - Admin-managed rules with immutable order shipping snapshots
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.shipping_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9-]+$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  scope text NOT NULL CHECK (scope IN ('domestic', 'international')),
  default_currency char(3) NOT NULL REFERENCES public.currencies(code),
  tax_rate_bps integer CHECK (tax_rate_bps IS NULL OR tax_rate_bps BETWEEN 0 AND 10000),
  priority integer NOT NULL DEFAULT 100 CHECK (priority >= 0),
  is_fallback boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  description text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipping_zones_intl_fallback
  ON public.shipping_zones (scope)
  WHERE is_fallback = true AND is_active = true;

CREATE INDEX IF NOT EXISTS idx_shipping_zones_scope_active
  ON public.shipping_zones (scope, is_active, priority);

DROP TRIGGER IF EXISTS trg_shipping_zones_updated_at ON public.shipping_zones;
CREATE TRIGGER trg_shipping_zones_updated_at
  BEFORE UPDATE ON public.shipping_zones
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_audit_shipping_zones ON public.shipping_zones;
CREATE TRIGGER trg_audit_shipping_zones
  AFTER INSERT OR UPDATE OR DELETE ON public.shipping_zones
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_admin_table_mutation();

-- Country-to-zone mapping (supports country-wide mapping + optional city specificity inside BD)
CREATE TABLE IF NOT EXISTS public.shipping_zone_countries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id uuid NOT NULL REFERENCES public.shipping_zones(id) ON DELETE CASCADE,
  country_code char(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  city_pattern text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_zone_country_whole
  ON public.shipping_zone_countries (country_code)
  WHERE city_pattern IS NULL AND is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_zone_country_city
  ON public.shipping_zone_countries (country_code, lower(city_pattern))
  WHERE city_pattern IS NOT NULL AND is_active = true;

CREATE INDEX IF NOT EXISTS idx_zone_countries_lookup
  ON public.shipping_zone_countries (country_code, is_active);

DROP TRIGGER IF EXISTS trg_shipping_zone_countries_updated_at ON public.shipping_zone_countries;
CREATE TRIGGER trg_shipping_zone_countries_updated_at
  BEFORE UPDATE ON public.shipping_zone_countries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Delivery & Air Shipping Methods
CREATE TABLE IF NOT EXISTS public.shipping_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_-]+$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  scope text NOT NULL CHECK (scope IN ('domestic', 'international')),
  service_tier text NOT NULL CHECK (service_tier IN ('standard', 'express')),
  transport_mode text NOT NULL DEFAULT 'ground' CHECK (transport_mode IN ('ground', 'air')),
  supports_cod boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  description text DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shipping_methods_scope_active
  ON public.shipping_methods (scope, is_active, display_order);

DROP TRIGGER IF EXISTS trg_shipping_methods_updated_at ON public.shipping_methods;
CREATE TRIGGER trg_shipping_methods_updated_at
  BEFORE UPDATE ON public.shipping_methods
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_audit_shipping_methods ON public.shipping_methods;
CREATE TRIGGER trg_audit_shipping_methods
  AFTER INSERT OR UPDATE OR DELETE ON public.shipping_methods
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_admin_table_mutation();

-- Currency-specific, Weight/Package-based Shipping Rates
CREATE TABLE IF NOT EXISTS public.shipping_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id uuid NOT NULL REFERENCES public.shipping_zones(id) ON DELETE CASCADE,
  method_id uuid NOT NULL REFERENCES public.shipping_methods(id) ON DELETE CASCADE,
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  pricing_model text NOT NULL DEFAULT 'weight_tiered' CHECK (
    pricing_model IN ('flat', 'weight_tiered', 'package_tiered')
  ),
  base_rate_minor integer NOT NULL CHECK (base_rate_minor >= 0),
  handling_fee_minor integer NOT NULL DEFAULT 0 CHECK (handling_fee_minor >= 0),
  included_weight_grams integer NOT NULL DEFAULT 500 CHECK (included_weight_grams >= 0),
  weight_step_grams integer NOT NULL DEFAULT 500 CHECK (weight_step_grams > 0),
  per_step_rate_minor integer NOT NULL DEFAULT 0 CHECK (per_step_rate_minor >= 0),
  oversized_surcharge_minor integer NOT NULL DEFAULT 0 CHECK (oversized_surcharge_minor >= 0),
  free_shipping_threshold_minor integer CHECK (
    free_shipping_threshold_minor IS NULL OR free_shipping_threshold_minor >= 0
  ),
  min_weight_grams integer NOT NULL DEFAULT 0 CHECK (min_weight_grams >= 0),
  max_weight_grams integer CHECK (max_weight_grams IS NULL OR max_weight_grams >= min_weight_grams),
  estimated_min_days integer NOT NULL CHECK (estimated_min_days >= 0),
  estimated_max_days integer NOT NULL CHECK (estimated_max_days >= estimated_min_days),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_shipping_rates_zone_method_curr_weight UNIQUE (
    zone_id,
    method_id,
    currency,
    min_weight_grams
  )
);

CREATE INDEX IF NOT EXISTS idx_shipping_rates_lookup
  ON public.shipping_rates (zone_id, method_id, currency, is_active);

DROP TRIGGER IF EXISTS trg_shipping_rates_updated_at ON public.shipping_rates;
CREATE TRIGGER trg_shipping_rates_updated_at
  BEFORE UPDATE ON public.shipping_rates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_audit_shipping_rates ON public.shipping_rates;
CREATE TRIGGER trg_audit_shipping_rates
  AFTER INSERT OR UPDATE OR DELETE ON public.shipping_rates
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_admin_table_mutation();

-- Link orders & shipments cleanly to selected shipping zone/method + immutable rate snapshot
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shipping_zone_id uuid REFERENCES public.shipping_zones(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS shipping_method_id uuid REFERENCES public.shipping_methods(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS shipping_rate_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS shipping_method_id uuid REFERENCES public.shipping_methods(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS service_tier text DEFAULT '',
  ADD COLUMN IF NOT EXISTS estimated_min_days integer,
  ADD COLUMN IF NOT EXISTS estimated_max_days integer;
