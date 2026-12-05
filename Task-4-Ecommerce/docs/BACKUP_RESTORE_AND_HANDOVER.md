# AromaByte — Environment, Backup/Restore, Operations & Handover Guide

**Project:** AromaByte Multi-Currency E-Commerce Demo Platform (`aromabyte-dev`, `ddomvruuubowwroiscwf`)  
**Canonical Directory:** `E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce`

---

## 1. Environment Variables & Local Client Configuration (Zero Secrets Stored)

[`.env.example`](../.env.example) documents backend/CLI environment variable names without ever storing secrets in the repository.

| Key Name | Scope | Purpose / Safety Rule |
|---|---|---|
| `SUPABASE_URL` | Frontend / CLI | Project HTTPS URL (`https://<project-ref>.supabase.co`) |
| `SUPABASE_PUBLISHABLE_KEY` | Frontend only | Public `sb_publishable_...` / anon key allowed in `js/config.local.js` (gitignored, copied from [`js/config.example.js`](../js/config.example.js)) |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server/SQL only | **NEVER** place in `js/config*.js` or browser code ([`js/services/supabase-client.js`](../js/services/supabase-client.js) actively rejects `sb_secret_` / `service_role` keys) |
| `STORE_BASE_CURRENCY` | Reference (`BDT`) | Authoritative base pricing unit (`BDT` poisha in PostgreSQL) |
| `STORE_SUPPORTED_CURRENCIES` | Reference (`BDT,USD`) | Supported display/checkout currencies |
| `DEFAULT_INTL_CURRENCY` | Reference (`USD`) | International shipping/billing currency |
| `APP_BASE_URL` | Auth redirects | Local or hosted URL matching Supabase Auth Redirect URLs |
| `PAYMENT_GATEWAY_MODE` | Simulation (`sandbox`) | Real money gateways remain disabled (`store_settings.online_payment_enabled = false`) |
| `PAYMENT_GATEWAY_PROVIDER` / `_STORE_ID` / `_SECRET` / `_WEBHOOK_SECRET` | Reserved placeholders | Intentionally unconfigured while AromaByte runs in Demo Simulation Mode |

---

## 2. Supabase Dashboard Configuration Checklist

Before opening external staging/production links, confirm these settings in the Supabase Dashboard (`aromabyte-dev`):

1. **Authentication -> URL Configuration:**
   - Local development (`node scripts/serve-local.mjs` or `python -m http.server 5500`): add `http://127.0.0.1:5500/**` and `http://localhost:5500/**` to **Additional Redirect URLs**, plus your deployed domain (`https://<your-domain>/**`).
   - *(Note: checked [`supabase/config.jsonc`](../supabase/config.jsonc) defaults are `site_url: "http://127.0.0.1:3000"`, `enable_signup: true`, `minimum_password_length: 6`, `otp_length: 6`.)*
2. **Authentication -> Providers (Email):**
   - Signups enabled (`enable_signup = true`); Email OTP / PKCE link redirects enabled so [`auth.html`](../auth.html) OTP verification & password recovery work cleanly.
3. **Storage -> `product-images` Bucket:**
   - Created by Migration `002` (`public = true`, `file_size_limit = 5242880` (`5 MB`), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']`).
   - Remote object count observed: `0` objects (storefront renders catalog seed paths / emoji fallbacks cleanly until admins upload images in [`admin.html`](../admin.html)).
4. **Database Backups (Hosted Supabase):**
   - Verified pre-Migration-012 status via Supabase CLI: `pitr_enabled: false`, `walg_enabled: true`, `backups: null`. External PG `17.12` logical backups are therefore mandatory before any remote DDL change.

---

## 3. Admin Provisioning Guide (Out-of-Band SQL Only)

Trigger `trg_profiles_protect_privileged` (`protect_profile_privileged_columns()` in Migration `001`) explicitly blocks any client JWT (`anon` / `authenticated`) from modifying `profiles.role` (`raises 'Forbidden: profile role can only be changed via privileged out-of-band administration.'`). No customer account can self-escalate via browser code.

To promote an existing registered user to `admin`, execute the following **out-of-band in Supabase Dashboard -> SQL Editor** (runs as `postgres` / `supabase_admin`):

```sql
-- 1. Promote an existing verified account to admin
UPDATE public.profiles
SET role = 'admin', updated_at = now()
WHERE lower(email) = lower('admin@example.com');

-- 2. Verify promotion
SELECT id, email, full_name, role, is_active
FROM public.profiles
WHERE lower(email) = lower('admin@example.com');
```

After promotion, that user can sign in via [`auth.html`](../auth.html) (`?local_config=1`) and access [`admin.html`](../admin.html). Never create shared hard-coded admin passwords in source files.

---

## 4. Demo Payment Simulation & COD Collection Guide

All payment flows in AromaByte operate in **strictly simulated Demo Mode** (`Simulation Mode — No Real Money Transferred`):

- **Store Settings Separation (`public.store_settings`):**
  - `cod_enabled`: toggles Cash on Delivery placement at checkout (`create_order_atomic()`).
  - `demo_payments_enabled` *(Migration `012`)*: toggles simulated online methods (`bkash`, `nagad`, `rocket`, `visa`, `mastercard`) across `create_order_atomic()`, `demo_initiate_payment()`, and `demo_complete_payment()`.
  - `online_payment_enabled`: stays **`false`** permanently until a signed webhook + backend payment server exists.
  - `online_payment_mode`: stays `'sandbox'` cleanly separated from `demo_payments_enabled`.
- **Eligible Channels:**
  - `cod`: all supported destinations (`BD` in `BDT`, international in `USD`).
  - `bkash`, `nagad`, `rocket`: domestic Bangladesh (`BD`) in `BDT` only (enforced in UI and PostgreSQL).
  - `visa`, `mastercard`: simulated cards for both `BDT` (`BD`) and `USD` (international). Zero real PAN, CVV, expiry, or PIN inputs exist or are accepted.
- **Simulated Lifecycle & Retry:**
  1. Customer selects channel -> `create_order_atomic` creates order + payment (`provider_reference` optional until gateway initiation for online channels; `DEMO-COD-...` + `cod_pending` ledger row for COD).
  2. Online demo orders enter `demo_initiate_payment` (`DEMO-<CHANNEL>-YYYYMMDD-NNNNNN`) -> customer chooses **Simulate Paid**, **Simulate Failed**, or **Simulate Cancelled** in [`checkout.html`](../checkout.html) or [`orders.html`](../orders.html).
  3. On `failed`/`cancelled`, inventory remains reserved while the order stays `pending_payment`, allowing unlimited retries or method switching until paid or customer-cancelled.
  4. On Demo COD delivery (`status = 'delivered'`), an admin records cash collection via [`admin.html`](../admin.html) -> `admin_mark_cod_collected()`, logging `DEMO-CODCOL-*` and `cod_collected` even if `cod_enabled` was later toggled off.

---

## 5. Multi-Currency & International Shipping Guide

- **Canonical Storage:** Products store `base_currency = 'BDT'`, `base_price_poisha` (integer minor unit: `100` poisha = `৳1.00`), optional `compare_at_base_poisha`, and optional `usd_override_cents`.
- **Rate Conversion:** `public.currency_rates` stores `BDT` <-> `USD` rate pairs (initial default `1 USD = 120.00 BDT` editable in Admin **Settings**). Server RPC `calculate_order_pricing` locks pricing on the backend regardless of browser tampering.
- **Shipping Zones & Tax Rules:**
  - Domestic (`BD`): `bd-dhaka`, `bd-nationwide` billed in `BDT` with `5%` domestic VAT (`tax_rate_bps` / domestic rules seeded in `002_seed_multicurrency_and_shipping.sql`).
  - International: `intl-south-asia`, `intl-asia-me`, `intl-europe-uk`, `intl-americas-row` billed in `USD`.
  - Weight-tier courier calculations run server-side via `resolve_shipping_zone`, `calculate_shipping_quote`, and `calculate_order_pricing` across 4 methods and 12 currency-specific rate tiers.

---

## 6. External PG `17.12` Backup & 3-Tier Disposable Restore Guide

Use [`scripts/backup-and-validate-pg17.ps1`](../scripts/backup-and-validate-pg17.ps1) on Windows PowerShell `5.1+` before any remote DDL change. *(Executed for Checkpoint 2 with `31/31` SHA-256 backup artifacts verified in `E:\Backups\aromabyte-dev\pre_m012_20261130_114700`.)*

- **Prerequisites (Checkpoint 1 — COMPLETE):** Native `PostgreSQL.PostgreSQL.17` (`17.12-2`) installed under `C:\Program Files\PostgreSQL\17\bin` (`pg_dump.exe`, `pg_restore.exe`, `psql.exe`, `initdb.exe`, `pg_ctl.exe` version `17.12`).
- **Security Guarantees Built into the Script:**
  - Never stores files inside the Git repository; writes to locked-down ACL folder `E:\Backups\aromabyte-dev\pre_m012_<timestamp>\`.
  - Uses masked `SecureString` input and a temporary ACL-restricted `PGPASSFILE` (`UTF-8` no-BOM) overwritten & deleted in `finally` (never `PGPASSWORD`, never credentials in argv or logs).
  - Separates Supabase-specific objects from vanilla PG (`public` schema + data via `01_public_full.dump`, `02_public_schema.sql`, `03_public_data.sql`; `04_supabase_migrations.sql`; `05_auth_data_supabase_only.sql` + `05b_auth_user_refs_for_test.csv` + `05c_auth_custom_triggers.sql`; `06_custom_roles.sql`; `07_storage_schema.dump` split via `pg_restore -l` into base tables, `07a_storage_buckets.sql`, `07b_storage_objects_rows.sql`, `07c_storage_policies.sql`, `07d_storage_triggers.sql` + `07d_storage_trigger_functions.sql`).
  - Spins up an isolated disposable PG `17.12` cluster on local port `55432` and fails loudly on any row-count mismatch, missing RPC signature, privilege leak (`server_confirm_online_payment`, `record_admin_audit`, `anon` RLS check), or missing trigger/policy.
  - Emits `SHA256_MANIFEST.csv` + `SHA256_MANIFEST.csv.sha256`.
- **What Hosted Supabase Still Requires Manually:** Export Auth URLs, email templates, SMTP credentials, and API keys checklist via Dashboard because Hosted GoTrue configuration lives outside SQL `pg_dump`.

---

## 7. Automated Testing & Local Verification Commands

Zero `npm install` steps are required (runs directly on Node.js 20+):

```powershell
Set-Location "E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce"
node --test tests/*.test.js
```

Current test suites in [`tests/`](../tests):
`api.test.js`, `auth.test.js`, `cart.test.js`, `checkout.test.js`, `completion-and-admin.test.js`, `currency-geo.test.js`, `demo-payments.test.js`, `filters.test.js`, `supabase-client-and-sync.test.js`, `supabase-foundation.test.js`, `utils.test.js`.

---

## 8. Known Limitations & Boundaries

1. **Authenticated Live Dashboard Browser QA Requires User Browser Session:** Isolated headless subagents cannot access the admin's authenticated session cookies/tokens; admin promotion (`mahinncs0491@gmail.com`) and audit logging were verified server-side, while full unit/guest/responsive browser verification completed cleanly (`85/85` tests, `0` console/network errors).
2. **Zero Uploaded Product Images in Remote Storage:** `product-images` currently contains `0` custom uploaded files remotely; catalog products render seeded URLs/SVG/placeholder handling until images are uploaded via [`admin.html`](../admin.html).
3. **No Live Money Processing:** By design, `store_settings.online_payment_enabled` is locked to `false`. Enabling real SSLCommerz/Stripe/bKash live merchant webhooks requires future server-side Edge Functions / webhook secrets + separate security review.
4. **No Supabase Edge Functions Used Yet:** All authoritative pricing, shipping calculation, order creation, and demo payment simulation logic executes inside hardened PostgreSQL `SECURITY DEFINER` RPCs (`supabase/functions/` is intentionally absent).

---

## 9. Deployment Checklist (Ordered Sequence)

- [x] **Gate 1 (Checkpoint 1):** Install `PostgreSQL.PostgreSQL.17` (`17.12-2`) and confirm `pg_dump --version` outputs `17.12`.
- [x] **Gate 2 (Checkpoint 2):** Run [`scripts/backup-and-validate-pg17.ps1`](../scripts/backup-and-validate-pg17.ps1); verified `31/31` SHA-256 backup files in `E:\Backups\aromabyte-dev\pre_m012_20261130_114700`.
- [x] **Gate 3 (Checkpoint 3):** Applied Migration `012` (`20261129150000_demo_multipayments.sql`) remotely and verified all `12` migrations (`001–012`) in sync.
- [x] **Gate 4 (Checkpoint 3.5):** Post-migration security verification completed (`payment_transactions` immutability, RPC grants, RLS).
- [x] **Gate 5 (Checkpoint 4):** Active admin promoted and verified (`mahinncs0491@gmail.com`, UUID `64808c92-9109-4b06-8732-f41f6c2d9e35`, `active_admin_count = 1`), and admin shipping schema mismatch fixed (`base_rate_minor`, `per_step_rate_minor`).
- [ ] **Gate 6 (Production Release):** Complete user-session authenticated live QA walkthrough below, approve GitHub commit/push, configure Supabase Auth Redirect URLs for the live domain, and deploy the static frontend via HTTPS host (see [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md)).

---

## 10. Post-Migration Live QA Verification Plan *(User Browser Session Checklist)*

Run against the live project using your authenticated customer/admin browser session (avoid modifying the preserved baseline demo order unless intentionally testing with a disposable test order):

1. **Auth & Account Continuity:** Register/sign in via `auth.html?local_config=1`; add default `BD` & `US` addresses on `account.html`; wishlist add/remove & reload persistence.
2. **Checkout — Demo COD (`BD` / `BDT`):** Add 2 products -> open `checkout.html` -> select `BD` address -> verify `BDT` + `5% VAT` + weight-tier shipping -> place `COD` order -> verify cart clears ONLY after RPC success, order appears on `orders.html`, and `payment_transactions` shows `cod_pending`.
3. **Checkout — Demo Online Wallet (`bKash` / `BDT` Fail -> Retry `Nagad` Succeed):** Select `BD` -> `bKash` -> `Place Order` -> **Simulate Failed** -> confirm order remains `pending_payment` and `payment_transactions` records `failed` -> retry with `Nagad` -> **Simulate Paid** -> confirm `paid` + `DEMO-NAGAD-*` receipt + `already_paid` idempotency.
4. **Checkout — International Card (`Visa` / `USD`):** Switch address to `US` -> verify wallet channels (`bKash`/`Nagad`/`Rocket`) hide/disable automatically and pricing converts cleanly to `USD` -> place `Visa` order -> **Simulate Paid** -> verify `USD` receipt & stock deduction.
5. **Admin Order, COD Collection & Catalog CRUD (`admin.html`):** Sign in as promoted admin -> inspect Overview, Orders, Products (`12` shipping rates under Settings & Shipping), Customers -> upload a test image to `product-images`, adjust stock, and record COD collection on a disposable delivered COD test order (`DEMO-CODCOL-*`).
6. **Cleanup:** Cancel or refund only disposable test orders so catalog stock returns cleanly to baseline while keeping any preserved demo order untouched.
