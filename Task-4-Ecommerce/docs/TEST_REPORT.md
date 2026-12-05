# AromaByte — Test & Verification Report

**Project:** AromaByte E-Commerce Platform (`Task-4-Ecommerce`)  
**Verification Date:** 2026-12-05

---

## 1. Automated Syntax & Unit Test Suite

All syntax checks and Node.js automated tests were re-executed after the final HTML/CSS/JS/test edits.

### Commands Executed
```powershell
Set-Location "E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce"
Get-ChildItem -Path js,tests,scripts -Recurse -File -Include *.js,*.mjs | ForEach-Object { node --check $_.FullName }
node --test tests/*.test.js
```

### Summary Counts
- **JS/MJS Syntax Validation (`node --check`):** **41 / 41 PASS** (`js/`, `tests/`, `scripts/`)
- **Automated Unit & Contract Tests (`node --test`):** **85 / 85 PASS**, **0 FAIL**, **0 SKIPPED** (`697.6 ms`)

### Suite Breakdown
| Test File | Scope Covered | Result |
|---|---|---|
| `tests/api.test.js` | Product normalization, HTTP error/timeout fallback (`3` tests) | PASS |
| `tests/auth.test.js` | Validators, signup/OTP (`6–8` digits), PKCE callback parsing, password recovery, session caching, profile protection, `local_config=1` callback safety (`19` tests) | PASS |
| `tests/cart.test.js` | Cart add/update/remove, corrupted storage recovery, clear (`7` tests) | PASS |
| `tests/checkout.test.js` | Deterministic order numbers, empty cart rejection, simulation notice (`3` tests) | PASS |
| `tests/completion-and-admin.test.js` | Migration 012 error detection, missing artifact fallback, `assertAdminSession`, dashboard KPIs, order state transitions, product/image/settings guards, `base_rate_minor` / `per_step_rate_minor` regression assertions (`16` tests) | PASS |
| `tests/currency-geo.test.js` | Integer BigInt BDT↔USD conversion, formatting, geo currency selection (`4` tests) | PASS |
| `tests/demo-payments.test.js` | Channel eligibility (`BD` vs international), `assertNoSensitivePaymentFields`, `DEMO-*` ref validation, `create_order_atomic` 9-arg contract, `demo_initiate_payment` / `demo_complete_payment` / `admin_mark_cod_collected` / `cancelCustomerOrder` (`9` tests) | PASS |
| `tests/filters.test.js` | Category, search, sort composition & immutability (`4` tests) | PASS |
| `tests/supabase-client-and-sync.test.js` | `service_role`/`sb_secret_` browser rejection, UUID catalog normalization, deterministic ordering, guest cart reconciliation (`6` tests) | PASS |
| `tests/supabase-foundation.test.js` | Gitignore/env safety, `12` SQL migrations + `2` seeds structural/SHA-256 verification for frozen `001–011`, `23`-table RLS & security boundary checks (`7` tests) | PASS |
| `tests/utils.test.js` | Integer cents math, category labels, safe URL sanitization, `parseValidProductId`, `buildStorePageHref` / `syncLocalConfigLinks` (`7` tests) | PASS |

---

## 2. Live Browser & Responsive Verification (Guest / Unauthenticated Scope)

Served locally via `node scripts/serve-local.mjs` at `http://127.0.0.1:5500` with `?local_config=1` connected to `aromabyte-dev` (`ddomvruuubowwroiscwf`). No test accounts or live orders/payments were created.

| Check | Viewports Tested | Outcome | Observed Evidence |
|---|---|---|---|
| Storefront Supabase Catalog (`index.html`) | `1280×800`, `768×1024`, `390×844` | **PASS** | Loaded `20/20` products (`Live Supabase DB`); category filter (`Electronics` -> `6`), search (`Ring` -> `1`), sorting (`Price: Low to High` -> `৳790.00`, `High to Low` -> `৳98,500.00`) all passed |
| Product Detail & Links (`product.html`) | `1280×800`, `768×1024`, `390×844` | **PASS** | Card `href` & breadcrumbs preserved `local_config=1` (`./index.html?category=electronics&local_config=1`) |
| Quick View Modal & Cart Drawer | `1280×800` | **PASS** | Modal opened (`role="dialog"`) and closed on `Escape`; Cart added item, incremented/decremented (`৳7,850.00` -> `৳15,700.00`), cleared cleanly; simulation notice verified; `.cart-drawer` closed shadow fixed afterward via `visibility: hidden` |
| Auth Views (`auth.html`) | `1280×800`, `390×844` | **PASS** | `Sign In`, `Create Account`, and `Recover your password` tabs/views switched cleanly; nav & Admin portal links preserved `local_config=1` |
| Guest-Guarded Pages (`account.html`, `checkout.html`, `orders.html`, `admin.html`) | `390×844` | **PASS** | Friendly guest/admin gates rendered cleanly with `local_config=1` sign-in CTAs and visible simulation notices on `checkout`/`orders`/`admin` |
| Horizontal Overflow (`scrollWidth <= innerWidth` & horizontal wheel) | `1280×800`, `768×1024`, `390×844` | **PASS** | `0px` horizontal overflow across all `7` tested pages |
| Mobile Collapsible Hamburger Menu | `390×844` | **NOT IMPLEMENTED** | By design, mobile header uses responsive wrapping across two rows without horizontal overflow rather than a drawer toggle |
| Console & Network Errors | All visited pages | **PASS** | **0** browser console errors; **0** failed HTTP requests (`categories`, `products`, `currency_rates`, `store_settings` returned HTTP `200`) |

---

## 3. Authenticated & Live Privileged Verification Scope

- **Admin Account Verification (`mahinncs0491@gmail.com` / `64808c92-9109-4b06-8732-f41f6c2d9e35`):** Verified server-side via Supabase SQL (`role = 'admin'`, `is_active = true`, `active_admin_count = 1`, email confirmed, audit-log operation verified).
- **Live Authenticated Admin Dashboard UI & End-to-End Live Demo Payment Click-Through:** **PARTIAL** in automated tooling because isolated browser automation does not inherit the user's own authenticated browser session and automated runs are restricted from creating live database orders/users. All customer checkout, demo payment transitions, COD collection, and admin flows remain fully covered in unit/contract tests (`tests/demo-payments.test.js`, `tests/completion-and-admin.test.js`, `tests/auth.test.js`) and ready for manual walkthrough using [`docs/BACKUP_RESTORE_AND_HANDOVER.md`](./BACKUP_RESTORE_AND_HANDOVER.md) Section 10.
