# AromaByte — Supabase PostgreSQL, Multi-Currency & Shipping Foundation

This directory contains the PostgreSQL schema, Row Level Security (RLS) policies, Storage rules, transactional RPCs, multi-currency pricing engine (`BDT` & `USD`), and domestic/international shipping architecture for AromaByte.

---

## Migration Order

Apply migrations sequentially inside your Supabase SQL Editor or via `supabase db push` once a development project is linked:

1. `migrations/20261128200100_enums_and_profiles.sql` — Domain enums, `profiles`, zero-self-elevation role trigger, `is_admin()`, `handle_new_user()`, and `store_settings`.
2. `migrations/20261128200200_catalog_and_storage.sql` — `categories`, `products`, `product_images`, search index, and `product-images` Storage bucket.
3. `migrations/20261128200300_customer_commerce_tables.sql` — `addresses`, `wishlists`, default wishlist trigger, `wishlist_items`, and `cart_items`.
4. `migrations/20261128200400_orders_payments_shipments.sql` — `orders`, immutable `order_items`, append-only `order_status_history`, `shipments`, and `payments`.
5. `migrations/20261128200500_notifications_and_audit.sql` — `notifications` and immutable `admin_audit_logs` + automatic admin audit triggers.
6. `migrations/20261128200600_rls_policies.sql` — Enables RLS across base tables and defines `storage.objects` policies.
7. `migrations/20261128200700_transactional_rpcs.sql` — Initial RPC foundation (updated by `20261128201000_multicurrency_rls_and_rpcs.sql`).
8. `migrations/20261128200800_multicurrency_pricing.sql` — **Phase 1.1:** Adds `currencies` & `currency_rates` (`BDT`/`USD`), removes `CHECK (currency = 'BDT')` restrictions on transactional tables, standardizes `*_minor` columns on `orders`/`order_items`/`payments` while keeping canonical `products.base_price_poisha` + weights/oversized flags, and snapshots exchange rates at order time.
9. `migrations/20261128200900_shipping_zones_and_rates.sql` — **Phase 1.1:** Adds `shipping_zones`, `shipping_zone_countries`, `shipping_methods`, and `shipping_rates` for domestic Bangladesh and international air delivery.
10. `migrations/20261128201000_multicurrency_rls_and_rpcs.sql` — **Phase 1.1:** Adds RLS on currency/shipping tables, drops overloaded single-currency Phase 1 signatures, and implements `convert_base_poisha_to_minor()`, `resolve_shipping_zone()`, `calculate_shipping_quote()`, multi-currency `calculate_order_pricing()`, `create_order_atomic()`, `admin_record_refund()`, and `server_confirm_online_payment()`.
11. `migrations/20261128201100_harden_admin_audit_rpc.sql` — **Pre-Migration Security Hardening:** Explicitly revokes `EXECUTE` (`PUBLIC`, `anon`, `authenticated`) on `public.record_admin_audit(uuid, text, text, text, jsonb, jsonb, jsonb)` while preserving internal trigger and admin RPC logging.
12. `migrations/20261129150000_demo_multipayments.sql` — **Demo Multi-Payments Ledger:** Adds `store_settings.demo_payments_enabled`, `orders`/`payments` demo channel columns (`payment_channel`, `is_demo`, COD collection fields), append-only `public.payment_transactions` ledger with immutability trigger (`trg_payment_transactions_immutable`) and `DEMO-%`/no-card-secret constraints, `generate_demo_payment_ref()`, 9-arg `create_order_atomic()`, `demo_initiate_payment()`, `demo_complete_payment()`, and updated `admin_mark_cod_collected()`.

### Seed Files

1. `seed/001_seed_catalog.sql` — Idempotent seed of `4` categories and `20` clearly labeled `[Demo]` products with BDT base poisha prices and package weights.
2. `seed/002_seed_multicurrency_and_shipping.sql` — Idempotent seed of `6` shipping zones (Dhaka Metro, BD Nationwide, South Asia Air, Asia/Middle East Air, Europe/UK Air, Americas/ROW Air), country mappings, `4` delivery methods, and `12` currency-specific weight-tiered rate schedules.

---

## Multi-Currency & Minor-Unit Schema Decision

- **Canonical Catalog (`products`):** Every SKU maintains a single canonical base price in **BDT integer poisha** (`base_currency = 'BDT'`, `base_price_poisha integer`, optional `usd_override_cents integer`).
- **Transactional Tables (`orders`, `order_items`, `payments`, `shipping_rates`):** Store generic integer minor-unit columns (`*_minor` — poisha when `currency = 'BDT'`, cents when `currency = 'USD'`) paired with an explicit `currency` (`'BDT' | 'USD'`).
- **Conversion & Historical Isolation:** Since both BDT (`100` poisha) and USD (`100` cents) use exponent `2`, PostgreSQL computes `round(base_poisha::numeric / bdt_per_usd)::integer` via exact base-10 `numeric` arithmetic (no floating-point `float8`). Orders permanently snapshot `exchange_rate_bdt_per_usd`, `exchange_rate_snapshot`, `unit_price_minor`, `line_total_minor`, and `shipping_rate_snapshot` so future rate edits never alter historical orders.

---

## Shipping Zones & Methods Overview

| Zone | Scope | Default Currency | Tax Default | Delivery Methods Seeded |
|---|---|---|---|---|
| `bd-dhaka` | Domestic (`BD` · `dhaka%`) | `BDT` (`৳`) | `5.00%` (`500` bps) | `bd_standard` (`৳60` base), `bd_express` (`৳120` base) |
| `bd-nationwide` | Domestic (`BD` outside Dhaka) | `BDT` (`৳`) | `5.00%` (`500` bps) | `bd_standard` (`৳120` base), `bd_express` (`৳220` base) |
| `intl-south-asia` | International Air | `USD` (`$`) | `0.00%` | `intl_air_standard` (`$20` incl. handling), `intl_air_express` (`$35`) |
| `intl-asia-me` | International Air | `USD` (`$`) | `0.00%` | `intl_air_standard` (`$25` incl. handling), `intl_air_express` (`$42`) |
| `intl-europe-uk` | International Air | `USD` (`$`) | `0.00%` | `intl_air_standard` (`$29.50` incl. handling), `intl_air_express` (`$50`) |
| `intl-americas-row` *(fallback)* | International Air | `USD` (`$`) | `0.00%` | `intl_air_standard` (`$32` incl. handling), `intl_air_express` (`$54`) |

*(All rates, thresholds, tax basis points, and exchange rates are reviewable initial defaults editable by admins.)*
