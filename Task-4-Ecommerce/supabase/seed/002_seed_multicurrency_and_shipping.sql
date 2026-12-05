-- ============================================================================
-- AromaByte Seed 002: Domestic Bangladesh & International Air Shipping Zones,
-- Country Mappings, Delivery Methods, Currency-Specific Rates & Exchange Rates
-- NOTE: All rates and exchange rates are reviewable initial defaults editable by
--       admins via `currency_rates` and `shipping_rates`.
-- ============================================================================

-- 1. Shipping Zones (Domestic BD + Regional International Air)
INSERT INTO public.shipping_zones (
  id, code, name, scope, default_currency, tax_rate_bps, priority, is_fallback, is_active, description
)
VALUES
  (
    '00000000-0000-4000-8100-000000000001',
    'bd-dhaka', 'Bangladesh — Dhaka Metro', 'domestic', 'BDT', 500, 10, false, true,
    'Domestic delivery inside Dhaka Metropolitan area.'
  ),
  (
    '00000000-0000-4000-8100-000000000002',
    'bd-nationwide', 'Bangladesh — Nationwide', 'domestic', 'BDT', 500, 20, false, true,
    'Domestic delivery across all districts outside Dhaka Metro.'
  ),
  (
    '00000000-0000-4000-8100-000000000003',
    'intl-south-asia', 'International Air — South Asia', 'international', 'USD', 0, 30, false, true,
    'Air courier shipping to neighboring South Asian countries.'
  ),
  (
    '00000000-0000-4000-8100-000000000004',
    'intl-asia-me', 'International Air — Asia & Middle East', 'international', 'USD', 0, 40, false, true,
    'Air shipping to East/Southeast Asia and GCC/Middle East hubs.'
  ),
  (
    '00000000-0000-4000-8100-000000000005',
    'intl-europe-uk', 'International Air — Europe & UK', 'international', 'USD', 0, 50, false, true,
    'Air shipping to United Kingdom and European Union destinations.'
  ),
  (
    '00000000-0000-4000-8100-000000000006',
    'intl-americas-row', 'International Air — North America & Rest of World', 'international', 'USD', 0, 100, true, true,
    'Long-haul international air shipping to Americas, Oceania, and global fallback destinations.'
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  scope = EXCLUDED.scope,
  default_currency = EXCLUDED.default_currency,
  tax_rate_bps = EXCLUDED.tax_rate_bps,
  priority = EXCLUDED.priority,
  is_fallback = EXCLUDED.is_fallback,
  is_active = EXCLUDED.is_active,
  description = EXCLUDED.description;

-- 2. Country & City-to-Zone Mapping
INSERT INTO public.shipping_zone_countries (zone_id, country_code, city_pattern, is_active)
VALUES
  -- Bangladesh domestic (city-specific Dhaka first, whole BD nationwide fallback)
  ('00000000-0000-4000-8100-000000000001', 'BD', 'dhaka%', true),
  ('00000000-0000-4000-8100-000000000002', 'BD', NULL, true),

  -- South Asia
  ('00000000-0000-4000-8100-000000000003', 'IN', NULL, true),
  ('00000000-0000-4000-8100-000000000003', 'NP', NULL, true),
  ('00000000-0000-4000-8100-000000000003', 'BT', NULL, true),
  ('00000000-0000-4000-8100-000000000003', 'LK', NULL, true),
  ('00000000-0000-4000-8100-000000000003', 'MV', NULL, true),
  ('00000000-0000-4000-8100-000000000003', 'PK', NULL, true),

  -- Asia & Middle East
  ('00000000-0000-4000-8100-000000000004', 'AE', NULL, true),
  ('00000000-0000-4000-8100-000000000004', 'SA', NULL, true),
  ('00000000-0000-4000-8100-000000000004', 'QA', NULL, true),
  ('00000000-0000-4000-8100-000000000004', 'SG', NULL, true),
  ('00000000-0000-4000-8100-000000000004', 'MY', NULL, true),
  ('00000000-0000-4000-8100-000000000004', 'JP', NULL, true),
  ('00000000-0000-4000-8100-000000000004', 'KR', NULL, true),

  -- Europe & UK
  ('00000000-0000-4000-8100-000000000005', 'GB', NULL, true),
  ('00000000-0000-4000-8100-000000000005', 'DE', NULL, true),
  ('00000000-0000-4000-8100-000000000005', 'FR', NULL, true),
  ('00000000-0000-4000-8100-000000000005', 'IT', NULL, true),
  ('00000000-0000-4000-8100-000000000005', 'NL', NULL, true),
  ('00000000-0000-4000-8100-000000000005', 'ES', NULL, true),

  -- North America & Oceania (other countries automatically hit international fallback zone)
  ('00000000-0000-4000-8100-000000000006', 'US', NULL, true),
  ('00000000-0000-4000-8100-000000000006', 'CA', NULL, true),
  ('00000000-0000-4000-8100-000000000006', 'AU', NULL, true),
  ('00000000-0000-4000-8100-000000000006', 'NZ', NULL, true)
ON CONFLICT DO NOTHING;

-- 3. Shipping Methods (Domestic Delivery + International Standard & Express Air)
INSERT INTO public.shipping_methods (
  id, code, name, scope, service_tier, transport_mode, supports_cod, display_order, description, is_active
)
VALUES
  (
    '00000000-0000-4000-8200-000000000001',
    'bd_standard', 'Bangladesh Standard Delivery', 'domestic', 'standard', 'ground', true, 1,
    'Tracked domestic courier delivery across Bangladesh.', true
  ),
  (
    '00000000-0000-4000-8200-000000000002',
    'bd_express', 'Bangladesh Priority Express', 'domestic', 'express', 'ground', true, 2,
    'Accelerated next-day / priority domestic courier.', true
  ),
  (
    '00000000-0000-4000-8200-000000000003',
    'intl_air_standard', 'International Standard Air', 'international', 'standard', 'air', false, 3,
    'Tracked international air parcel delivery (no COD outside Bangladesh).', true
  ),
  (
    '00000000-0000-4000-8200-000000000004',
    'intl_air_express', 'International Express Air', 'international', 'express', 'air', false, 4,
    'Priority international express air courier.', true
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  scope = EXCLUDED.scope,
  service_tier = EXCLUDED.service_tier,
  transport_mode = EXCLUDED.transport_mode,
  supports_cod = EXCLUDED.supports_cod,
  display_order = EXCLUDED.display_order,
  description = EXCLUDED.description,
  is_active = EXCLUDED.is_active;

-- 4. Currency-Specific, Weight-Tiered Shipping Rates
--    Domestic rates in BDT poisha; International air rates in USD cents (markedly higher than domestic).
INSERT INTO public.shipping_rates (
  zone_id, method_id, currency, pricing_model,
  base_rate_minor, handling_fee_minor, included_weight_grams, weight_step_grams, per_step_rate_minor,
  oversized_surcharge_minor, free_shipping_threshold_minor,
  min_weight_grams, max_weight_grams, estimated_min_days, estimated_max_days, is_active
)
VALUES
  -- Dhaka Metro (BDT poisha: BDT 60 base, free over BDT 2,500)
  (
    '00000000-0000-4000-8100-000000000001', '00000000-0000-4000-8200-000000000001',
    'BDT', 'weight_tiered', 6000, 0, 1000, 1000, 2000, 15000, 250000, 0, NULL, 1, 3, true
  ),
  (
    '00000000-0000-4000-8100-000000000001', '00000000-0000-4000-8200-000000000002',
    'BDT', 'weight_tiered', 12000, 1000, 1000, 1000, 3500, 25000, NULL, 0, NULL, 1, 1, true
  ),

  -- Bangladesh Nationwide (BDT poisha: BDT 120 base, free over BDT 3,500)
  (
    '00000000-0000-4000-8100-000000000002', '00000000-0000-4000-8200-000000000001',
    'BDT', 'weight_tiered', 12000, 0, 1000, 1000, 3000, 25000, 350000, 0, NULL, 2, 5, true
  ),
  (
    '00000000-0000-4000-8100-000000000002', '00000000-0000-4000-8200-000000000002',
    'BDT', 'weight_tiered', 22000, 1500, 1000, 1000, 5000, 40000, NULL, 0, NULL, 1, 2, true
  ),

  -- International Air: South Asia (USD cents: $18 + $2 handling = $20 base up to 500g, +$4.50/500g)
  (
    '00000000-0000-4000-8100-000000000003', '00000000-0000-4000-8200-000000000003',
    'USD', 'weight_tiered', 1800, 200, 500, 500, 450, 1200, NULL, 0, NULL, 5, 9, true
  ),
  (
    '00000000-0000-4000-8100-000000000003', '00000000-0000-4000-8200-000000000004',
    'USD', 'weight_tiered', 3200, 300, 500, 500, 700, 1800, NULL, 0, NULL, 2, 4, true
  ),

  -- International Air: Asia & Middle East ($22 + $3 handling = $25 base up to 500g, +$6.00/500g)
  (
    '00000000-0000-4000-8100-000000000004', '00000000-0000-4000-8200-000000000003',
    'USD', 'weight_tiered', 2200, 300, 500, 500, 600, 1500, NULL, 0, NULL, 6, 10, true
  ),
  (
    '00000000-0000-4000-8100-000000000004', '00000000-0000-4000-8200-000000000004',
    'USD', 'weight_tiered', 3800, 400, 500, 500, 900, 2200, NULL, 0, NULL, 3, 5, true
  ),

  -- International Air: Europe & UK ($26 + $3.50 handling = $29.50 base up to 500g, +$7.50/500g)
  (
    '00000000-0000-4000-8100-000000000005', '00000000-0000-4000-8200-000000000003',
    'USD', 'weight_tiered', 2600, 350, 500, 500, 750, 2000, NULL, 0, NULL, 7, 12, true
  ),
  (
    '00000000-0000-4000-8100-000000000005', '00000000-0000-4000-8200-000000000004',
    'USD', 'weight_tiered', 4500, 500, 500, 500, 1100, 2800, NULL, 0, NULL, 3, 6, true
  ),

  -- International Air: North America & Rest of World ($28 + $4 handling = $32 base up to 500g, +$8.50/500g)
  (
    '00000000-0000-4000-8100-000000000006', '00000000-0000-4000-8200-000000000003',
    'USD', 'weight_tiered', 2800, 400, 500, 500, 850, 2500, NULL, 0, NULL, 8, 14, true
  ),
  (
    '00000000-0000-4000-8100-000000000006', '00000000-0000-4000-8200-000000000004',
    'USD', 'weight_tiered', 4900, 500, 500, 500, 1250, 3500, NULL, 0, NULL, 4, 7, true
  )
ON CONFLICT (zone_id, method_id, currency, min_weight_grams) DO UPDATE SET
  pricing_model = EXCLUDED.pricing_model,
  base_rate_minor = EXCLUDED.base_rate_minor,
  handling_fee_minor = EXCLUDED.handling_fee_minor,
  included_weight_grams = EXCLUDED.included_weight_grams,
  weight_step_grams = EXCLUDED.weight_step_grams,
  per_step_rate_minor = EXCLUDED.per_step_rate_minor,
  oversized_surcharge_minor = EXCLUDED.oversized_surcharge_minor,
  free_shipping_threshold_minor = EXCLUDED.free_shipping_threshold_minor,
  estimated_min_days = EXCLUDED.estimated_min_days,
  estimated_max_days = EXCLUDED.estimated_max_days,
  is_active = EXCLUDED.is_active;
