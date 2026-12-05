# AromaByte — Full-Stack Multi-Currency E-Commerce Demo Platform

**DATHEON Full Stack Web Development Internship · Task 4**  
**Canonical Directory:** `E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce`

> **Simulation Notice — No Real Money Transferred**  
> All online wallets (`bKash`, `Nagad`, `Rocket`), cards (`Visa`, `Mastercard`), and `COD` collection workflows in AromaByte operate **strictly in Demo Simulation Mode**. Live merchant payment gateways remain permanently disabled (`store_settings.online_payment_enabled = false`), and zero card numbers, CVVs, expiries, or mobile wallet PINs are ever requested or stored.

---

## Architecture Overview

- **Frontend:** Semantic HTML5, modular CSS3 (`css/tokens.css`, `css/styles.css`, `css/responsive.css`, `css/auth.css`, `css/checkout-orders.css`), and native ES Modules (`js/`, `js/services/`, `js/ui/`) with **zero framework or bundler dependencies**.
- **Backend Platform (Supabase Production):**
  - **PostgreSQL 17.12** schema (`22` tables across Migrations `001–011`, plus `payment_transactions` added in Migration `012` for `23` public tables total)
  - **Row Level Security (RLS)** enabled on all `23` public tables + `storage.objects`
  - **`SECURITY DEFINER` RPCs** for atomic stock reservation, server-computed multi-currency pricing, shipping zone quotes, demo multi-payment transitions, and admin fulfillment/refund/stock auditing
  - **Supabase Auth** (dual-mode OTP `6–8` digits + PKCE confirmation links + recovery flow)
  - **Supabase Storage** (`product-images` bucket: `5 MB` cap, `JPEG`/`PNG`/`WebP`)

### Frontend Pages

| Page | Purpose | Access Scope |
|---|---|---|
| [`index.html`](./index.html) | Editorial storefront, category showcase, New Arrivals, Top Rated, live search, sorting, wishlist hearts, cart drawer | Public + Authenticated Sync |
| [`product.html`](./product.html) | Multi-image gallery, SKU, package weight, canonical base price, compare-at pricing, wishlist save | Public + Authenticated Sync |
| [`auth.html`](./auth.html) | Login, Registration, OTP Verification, Password Recovery, PKCE link handler, Admin Portal shortcut | Public |
| [`account.html`](./account.html) | Profile editor, saved addresses CRUD, wishlist + Move-to-Cart, recent orders, notifications | Authenticated Customer / Admin |
| [`checkout.html`](./checkout.html) | Saved/inline address editing, zone courier selector, server quote verification, COD & Demo gateway flow + retry switcher | Authenticated Customer / Admin |
| [`orders.html`](./orders.html) | Order history, tracking timeline, append-only `payment_transactions` ledger, `DEMO-*` receipts, retry/cancel | Authenticated Owner / Admin |
| [`admin.html`](./admin.html) | 12 KPIs, order status/courier tracking, COD collection, demo refunds, product/category/stock CRUD, read-only customers, store settings | **Strict Admin Role (`profiles.role = 'admin'`)** |

---

## Multi-Currency & International Shipping

- **Canonical Pricing:** Products store BDT integer **poisha** (`base_currency = 'BDT'`, `base_price_poisha`, optional `usd_override_cents`).
- **Regional Currency Rules:** Bangladesh (`BD`) destinations default to `BDT (৳)` (`5%` VAT seeded for `bd-dhaka` / `bd-nationwide`); international addresses resolve to `USD ($)` via active `currency_rates` (`1 USD = 120.00 BDT` initial default).
- **Weight & Zone Quotes:** Server RPCs (`resolve_shipping_zone`, `calculate_shipping_quote`, `calculate_order_pricing`) compute shipping across 6 seeded zones (`bd-dhaka`, `bd-nationwide`, `intl-south-asia`, `intl-asia-me`, `intl-europe-uk`, `intl-americas-row`), 4 methods, and 12 currency-specific weight-tier rate rows.

---

## Local Development Setup

Because AromaByte uses native ES Modules (`<script type="module">`), always serve over HTTP (not `file://`):

```powershell
Set-Location "E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce"
node scripts/serve-local.mjs
```

*(Alternative if Python 3 is installed on `PATH`: `python -m http.server 5500`.)*

Configure `js/config.local.js` (gitignored, copied from [`js/config.example.js`](./js/config.example.js)) with **only** your Supabase Project URL and `sb_publishable_...` key — **never** `sb_secret_` or `service_role` keys. Then open:

- **Storefront:** `http://127.0.0.1:5500/index.html?local_config=1`
- **Sign In / Admin Portal:** `http://127.0.0.1:5500/auth.html?local_config=1`
- **Account Hub:** `http://127.0.0.1:5500/account.html?local_config=1`
- **Checkout:** `http://127.0.0.1:5500/checkout.html?local_config=1`
- **Orders:** `http://127.0.0.1:5500/orders.html?local_config=1`
- **Admin Dashboard:** `http://127.0.0.1:5500/admin.html?local_config=1`

---

## Automated Local Testing

Requires Node.js 20+ (zero `npm install` needed):

```powershell
Set-Location "E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce"
node --test tests/*.test.js
```

*(Latest documented local run: `85/85` automated tests passed; `41/41` `.js`/`.mjs` syntax checks passed. Re-run locally after any code changes.)*

---

## Documentation & Release Guides

- **Project Completion Report:** [`docs/PROJECT_COMPLETION_REPORT.md`](./docs/PROJECT_COMPLETION_REPORT.md)
- **Database & Security Audit:** [`docs/DATABASE_AND_SECURITY_AUDIT.md`](./docs/DATABASE_AND_SECURITY_AUDIT.md)
- **Test & Verification Report:** [`docs/TEST_REPORT.md`](./docs/TEST_REPORT.md)
- **Deployment Guide:** [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md)
- **Environment Variables Reference:** [`docs/ENVIRONMENT_VARIABLES.md`](./docs/ENVIRONMENT_VARIABLES.md)
- **Supabase Schema Overview:** [`supabase/README.md`](./supabase/README.md)
- **Migration 012 Pre-Execution & Rollback Audit:** [`docs/MIGRATION_012_PRE_EXECUTION_AUDIT.md`](./docs/MIGRATION_012_PRE_EXECUTION_AUDIT.md)
- **Backup, Restore, Operations & Handover Guide:** [`docs/BACKUP_RESTORE_AND_HANDOVER.md`](./docs/BACKUP_RESTORE_AND_HANDOVER.md)
- **PG 17.12 Backup & Validation Script:** [`scripts/backup-and-validate-pg17.ps1`](./scripts/backup-and-validate-pg17.ps1)
