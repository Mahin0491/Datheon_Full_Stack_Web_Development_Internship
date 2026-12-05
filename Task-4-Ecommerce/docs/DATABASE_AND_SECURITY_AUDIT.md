# AromaByte — Database & Security Audit Report

**Supabase Project:** `aromabyte-dev` (`ddomvruuubowwroiscwf`, `ap-southeast-2`)  
**Database Engine:** PostgreSQL `17.12`  
**Audit Date:** 2026-12-05

---

## 1. Migration Inventory & Remote Sync Status

Verified via `npx --yes supabase migration list --remote`: all `12` migrations match locally and remotely.

| # | Migration File | Scope | Remote Status |
|---|---|---|---|
| 001 | `20261128200100_enums_and_profiles.sql` | Domain enums, `profiles`, `is_admin()`, `protect_profile_privileged_columns()`, `handle_new_user()`, `store_settings` | Applied |
| 002 | `20261128200200_catalog_and_storage.sql` | `categories`, `products`, `product_images`, search index, `product-images` bucket (`5 MB`, JPEG/PNG/WebP) | Applied |
| 003 | `20261128200300_customer_commerce_tables.sql` | `addresses`, `wishlists`, `wishlist_items`, `cart_items` | Applied |
| 004 | `20261128200400_orders_payments_shipments.sql` | `orders`, `order_items`, `order_status_history`, `shipments`, `payments`, immutability triggers | Applied |
| 005 | `20261128200500_notifications_and_audit.sql` | `notifications`, `admin_audit_logs`, `record_admin_audit()`, `audit_admin_table_mutation()` triggers | Applied |
| 006 | `20261128200600_rls_policies.sql` | Enables RLS on base tables + defines owner/admin policies + `storage.objects` policies | Applied |
| 007 | `20261128200700_transactional_rpcs.sql` | Initial Phase 1 transactional/admin RPCs (`merge`/`sync_guest_cart_items`, cancel, return, status, shipment, stock) | Applied |
| 008 | `20261128200800_multicurrency_pricing.sql` | `currencies`, `currency_rates` (`BDT`/`USD`), minor-unit columns & order rate snapshots | Applied |
| 009 | `20261128200900_shipping_zones_and_rates.sql` | `shipping_zones`, `shipping_zone_countries`, `shipping_methods`, `shipping_rates` | Applied |
| 010 | `20261128201000_multicurrency_rls_and_rpcs.sql` | RLS on currency/shipping tables, weight-tier quotes, multi-currency `create_order_atomic`, refund, webhook RPC | Applied |
| 011 | `20261128201100_harden_admin_audit_rpc.sql` | Revokes direct `EXECUTE` on `record_admin_audit()` from `PUBLIC`, `anon`, `authenticated` | Applied |
| 012 | `20261129150000_demo_multipayments.sql` | `demo_payments_enabled`, `payment_transactions` ledger + immutability trigger, 9-arg `create_order_atomic`, `demo_initiate_payment`, `demo_complete_payment`, `admin_mark_cod_collected` | Applied |

Seed datasets present: `20` products, `4` categories, `6` shipping zones, `4` shipping methods, `12` shipping rates, `2` currency rates, and `1` baseline demo order.

---

## 2. Row Level Security (RLS) Matrix (All 23 Public Tables + Storage)

RLS is **enabled on all `23` `public` schema tables**. PostgreSQL denies by default whenever no policy matches.

| Table | `anon` Access | `authenticated` Customer | `authenticated` Admin (`is_admin()`) | Notes / Defense Controls |
|---|---|---|---|---|
| `profiles` | None | `SELECT` & `UPDATE` own (`auth.uid() = id`) | `SELECT` & `UPDATE` all | `trg_profiles_protect_privileged` blocks non-`service_role` edits to `role` and non-admin edits to `is_active`; no client `INSERT`/`DELETE` |
| `store_settings` | `SELECT` | `SELECT` | `ALL` | Frontend locks `online_payment_enabled = false` |
| `categories`, `products` | `SELECT` active rows | `SELECT` active rows | `ALL` | Inactive items hidden from non-admins; audited via triggers |
| `product_images` | `SELECT` (parent product active) | `SELECT` (parent product active) | `ALL` | Bucket `image_url` constrained to `https://` or `./assets/` |
| `addresses`, `cart_items`, `wishlists` | None | `ALL` own (`auth.uid() = user_id`) | `ALL` own | Checkout ignores cart client prices and calculates server-side |
| `wishlist_items` | None | `ALL` via owned `wishlists.user_id` | `ALL` own | Enforced via `EXISTS` subquery |
| `orders`, `payments` | None | `SELECT` own (`auth.uid() = user_id`) | `SELECT` all | Writes only inside `SECURITY DEFINER` RPCs (see Section 5 ACL hardening note) |
| `order_items`, `order_status_history` | None | `SELECT` own (via `orders.user_id`) | `SELECT` all | Immutable after insert (`BEFORE UPDATE OR DELETE` trigger blocks mutations) |
| `shipments` | None | `SELECT` own (via `orders.user_id`) | `SELECT` all + `ALL` | Managed via `admin_assign_shipment()` |
| `notifications` | None | `SELECT` & `UPDATE` own | `SELECT` all? No — owner-scoped | `trg_notifications_protect_fields` restricts client `UPDATE` strictly to `is_read` & `read_at` |
| `admin_audit_logs` | None | None (`REVOKE INSERT,UPDATE,DELETE`) | `SELECT` only | `trg_admin_audit_logs_immutable` prevents `UPDATE`/`DELETE`; written via internal triggers & RPCs |
| `payment_transactions` | None (`REVOKE ALL`) | `SELECT` own (`GRANT SELECT` only) | `SELECT` all | `trg_payment_transactions_immutable` blocks `UPDATE`/`DELETE`; `DEMO-%` & no-card-secret CHECK constraints |
| `currencies`, `currency_rates` | `SELECT` active | `SELECT` active | `ALL` | Order snapshots preserve historical exchange rates |
| `shipping_zones`, `shipping_zone_countries`, `shipping_methods`, `shipping_rates` | `SELECT` active | `SELECT` active | `ALL` | Quote math executes in server RPCs |
| `storage.objects` (`product-images`) | `SELECT` public | `SELECT` public | `INSERT`/`UPDATE`/`DELETE` (`is_admin()`) | `5 MB` cap; `image/jpeg`, `image/png`, `image/webp` only |

---

## 3. Security Function, RPC & Trigger Audit

### Privilege Escalation & Identity Protection
- `public.is_admin()` (`SECURITY DEFINER`, `STABLE`, `SET search_path = public`): evaluates `profiles.id = auth.uid() AND role = 'admin' AND is_active = true`.
- `public.handle_new_user()`: always assigns `role = 'customer'` and `is_active = true`, ignoring any client metadata.
- `public.protect_profile_privileged_columns()` (`trg_profiles_protect_privileged`): raises `'Forbidden'` if a client attempts to change `profiles.role` (requires `service_role`, `postgres`, or `supabase_admin`) or self-modify `is_active`.
- **Verified Admin State:** Exactly `1` active admin confirmed (`mahinncs0491@gmail.com`, UUID `64808c92-9109-4b06-8732-f41f6c2d9e35`, email confirmed, `role = 'admin'`, `is_active = true`).

### Sensitive RPC Execute Grants
| RPC Signature | `anon` | `authenticated` | `service_role` | Internal Auth Check |
|---|---|---|---|---|
| `create_order_atomic(uuid, payment_method, text, uuid, char, text, jsonb, text, boolean)` | Revoked | Granted | Default | `auth.uid()`, active owner address, server pricing & stock lock |
| `demo_initiate_payment(uuid, text, text)` | Revoked | Granted | Default | `auth.uid()` owner check, `demo_payments_enabled = true`, `is_demo = true` |
| `demo_complete_payment(uuid, text, text, text, text)` | Revoked | Granted | Default | `auth.uid()` owner check, valid `DEMO-*` initiation ledger match |
| `cancel_customer_order(uuid, text)` | Revoked | Granted | Default | `auth.uid()` owner check, allowed cancellable statuses |
| `admin_update_order_status`, `admin_assign_shipment`, `admin_adjust_stock`, `admin_mark_cod_collected`, `admin_record_refund` | Revoked | Granted | Default | Strict `IF NOT public.is_admin() THEN RAISE EXCEPTION` |
| `server_confirm_online_payment(uuid, text, text, char, integer, jsonb)` | Revoked | Revoked | Granted | Requires `request.jwt.claim.role = 'service_role'` (or superuser) |
| `record_admin_audit(...)`, `generate_demo_payment_ref(text)`, `prevent_payment_transaction_mutation()` | Revoked | Revoked | Restricted | Internal trigger/RPC execution only |

### Immutability Triggers Confirmed Active
- `trg_payment_transactions_immutable` (`prevent_payment_transaction_mutation()`) — blocks all `UPDATE`/`DELETE` on `public.payment_transactions`.
- `trg_admin_audit_logs_immutable` (`prevent_audit_log_mutation()`) — blocks all `UPDATE`/`DELETE` on `public.admin_audit_logs`.
- `trg_order_items_immutable` — blocks `UPDATE`/`DELETE` on `public.order_items`.
- `trg_order_status_history_immutable` — blocks `UPDATE`/`DELETE` on `public.order_status_history`.

---

## 4. Client Code, Secrets & Edge Function Review

- **Zero Service-Role Secrets in Repository:** `js/services/supabase-client.js` explicitly throws/blocks initialization if a `service_role` JWT or `sb_secret_` string is ever passed to the browser client. `js/config.local.js` and `supabase/.temp/` are strictly gitignored.
- **No Sensitive Payment Input Handling:** `demo-payment-service.js` (`assertNoSensitivePaymentFields`) and PostgreSQL constraint `chk_payment_transactions_no_card_secrets` reject keys including `card_number`, `cardNumber`, `pan`, `cvv`, `cvc`, `expiry`, `exp_month`, `exp_year`, `pin`, `mpin`, `otp`. Browser forms collect zero real card/PIN credentials.
- **Edge Functions:** `supabase/functions/` is not used in this demo release; all privileged pricing, inventory locking, and demo ledger transitions execute inside hardened PostgreSQL RPCs. Future live payment gateway integration must introduce authenticated webhooks via Supabase Edge Functions using `server_confirm_online_payment` (`service_role`).

---

## 5. Defense-in-Depth Recommendation (Non-Blocking)

- During Checkpoint 3.5, table-level default PostgreSQL `GRANT INSERT, UPDATE, DELETE` privileges were observed on `public.orders` and `public.payments` for `anon`/`authenticated`. Because **RLS is enabled with only `SELECT` policies** on both tables, PostgREST rejects all client `INSERT`/`UPDATE`/`DELETE` attempts cleanly (`PASS`). As optional defense-in-depth in a future migration, explicit `REVOKE INSERT, UPDATE, DELETE ON public.orders, public.payments FROM anon, authenticated;` can align table ACLs with `payment_transactions` and `admin_audit_logs`.
