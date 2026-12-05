# AromaByte — Project Completion Report

**Project:** AromaByte Full-Stack Multi-Currency E-Commerce Demo Platform (Task 4)  
**Canonical Directory:** `E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce`  
**Supabase Backend:** `aromabyte-dev` (`ddomvruuubowwroiscwf`, Region: `ap-southeast-2`)  
**Report Date:** 2026-12-05

---

## 1. Executive Summary

AromaByte is a static ES-module multi-currency (`BDT` / `USD`) e-commerce storefront and administrative management console backed by PostgreSQL 17.12 and Supabase Auth, Storage, Row Level Security (RLS), and `SECURITY DEFINER` RPCs.

All 12 database migrations (`001–012`), both idempotent seeds (`4` categories, `20` products, `6` shipping zones, `4` shipping methods, `12` shipping rate schedules, `2` currencies), backup validation (`31/31` SHA-256 files), single-admin promotion (`mahinncs0491@gmail.com`), frontend schema/navigation/accessibility fixes, and `85/85` automated unit checks have completed cleanly.

**Demo Payment Boundary:** `store_settings.online_payment_enabled` remains permanently locked to `false`. Simulated online wallets (`bKash`, `Nagad`, `Rocket`) and simulated cards (`Visa`, `Mastercard`) plus `COD` operate strictly under the notice:  
`Simulation Mode — No Real Money Transferred.`

---

## 2. Completed Features & Architecture

### Storefront & Customer Experience
- **Editorial Storefront (`index.html`, `js/app.js`, `js/ui/shell.js`):** Category filters, live search, sorting (`featured`, `price-asc`, `price-desc`, `rating`, `newest`), quick-view modal, wishlist hearts, persistent cart drawer synced cleanly when signed in via `sync_guest_cart_items()`.
- **Product Detail View (`product.html`, `js/product-page.js`):** Multi-image thumbnail gallery with live alt-text switching, SKU/weight metadata, canonical BDT price & USD conversion, compare-at pricing, and direct cart/wishlist actions.
- **Authentication (`auth.html`, `js/auth-page.js`, `js/services/auth-service.js`, `js/services/session-manager.js`):** Registration, email verification (`6–8` digit OTP + PKCE confirmation links), password recovery, redirect-target sanitization, inactive-profile blocking, and local-dev `?local_config=1` continuity.
- **Account Hub (`account.html`, `js/account-page.js`, `js/services/account-service.js`):** Profile editor (`full_name`, `phone`), saved shipping addresses CRUD, wishlist + move-to-cart, recent orders overview, and read notifications (`protect_notification_fields` trigger enforces read-only customer edits to `is_read`/`read_at`).
- **Checkout & Simulated Gateway (`checkout.html`, `js/checkout-page.js`, `js/ui/demo-payment-modal.js`, `js/services/checkout-service.js`, `js/services/demo-payment-service.js`):** Saved/inline address validation, regional channel gating (`bKash`/`Nagad`/`Rocket` restricted to Bangladesh `BD`/`BDT`; `Visa`/`Mastercard`/`COD` for eligible regions), server-authoritative `calculate_shipping_quote()` & `calculate_order_pricing()`, atomic order creation (`create_order_atomic` 9-arg), and interactive demo gateway modal (`Simulate Paid`, `Simulate Failed`, `Simulate Cancelled`).
- **Orders & Append-Only Ledger (`orders.html`, `js/orders-page.js`):** Order history, status timeline (`order_status_history`), append-only `payment_transactions` ledger (`DEMO-*` references), retry/switch payment channel flows on failed/cancelled attempts, customer cancellation (`cancel_customer_order`), and admin COD collection tab.

### Admin Operations Console (`admin.html`, `js/admin-page.js`, `js/services/admin-service.js`)
- Strict session & role validation via `assertAdminSession()` backed server-side by `public.is_admin()` (`profiles.role = 'admin' AND is_active = true`).
- Overview KPIs by currency, low-stock/out-of-stock alerts, pending/uncollected action queue.
- Order status workflow transitions (`admin_update_order_status`), courier tracking assignment (`admin_assign_shipment`), simulated COD collection (`admin_mark_cod_collected` emitting `DEMO-CODCOL-*`), and multi-currency refund recording (`admin_record_refund`).
- Product & category CRUD, stock adjustments (`admin_adjust_stock`), and Supabase Storage image upload (`product-images` bucket, `5 MB` cap, `JPEG`/`PNG`/`WebP`).
- Read-only registered accounts directory (zero secrets/tokens/OTPs exposed).
- Store settings & shipping schedule display (`base_rate_minor`, `per_step_rate_minor`, `included_weight_grams`, `weight_step_grams`, `free_shipping_threshold_minor`), preserving `online_payment_enabled = false`.

---

## 3. Issues Resolved During Final Completion

| Area | Fix Applied | Verification |
|---|---|---|
| `?local_config=1` Navigation Leakage | Extracted shared `buildStorePageHref()` and `syncLocalConfigLinks()` in `js/utils.js`; wired into `shell.js`, `app.js`, `product-page.js`, `auth-page.js`, `account-page.js`, `checkout-page.js`, `orders-page.js`, `admin-page.js` | Unit test (`tests/utils.test.js`) + live browser link/breadcrumb verification |
| Admin Shipping Schema Mismatch | Replaced obsolete `base_fee_minor` / `per_kg_fee_minor` references in `js/admin-service.js` and `js/admin-page.js` with `base_rate_minor`, `per_step_rate_minor`, `included_weight_grams`, `weight_step_grams` | Regression tests in `tests/completion-and-admin.test.js` (`85/85` suite) |
| Modal Accessibility & Background Lock | Added `setBackgroundShellLocked()` and `trapDialogTabKey()` in `js/ui/dom.js`; applied to both `shell.js` and `demo-payment-modal.js` | Syntax check (`41/41`) + Quick View / drawer keyboard close check |
| Cart Drawer Off-Screen Shadow Sliver | Added `visibility: hidden` (closed) and `visibility: visible` (`.is-open`) on `.cart-drawer` in `css/styles.css` | CSS rule verified; clean toggle transition |
| CSS Custom Properties & Responsive Layout | Added `--border-subtle` and `--accent-strong` to `css/tokens.css`; fixed header wrapping (`flex-wrap`, `.header-actions-end`), `min-width: 0` grid shrinkage, `.account-kpi-grid`, `.detail-specs` `420px` breakpoint, `.demo-gateway-surface` scroll bounds | Desktop (`1280×800`), Tablet (`768×1024`), and Mobile (`390×844`) verified with `0px` horizontal overflow across all `7` pages |
| Form Labels & Tab ARIA Semantics | Added `aria-label` to unlabelled inputs/selects in `admin.html`, `orders-page.js`, `admin-page.js`; added `aria-controls`, `role="tabpanel"`, `aria-labelledby` on tabbed interfaces in `auth.html`, `account.html`, `orders.html`, `admin.html` | Inspected across all `4` tabbed pages; `0` console errors |
| Unit Test Typo Fix | Fixed typo `parseProductIdentifier('abc')` -> `parseValidProductId('abc')` in `tests/utils.test.js` | `85/85` tests passing |

---

## 4. Known Limitations & Release Boundaries

1. **Authenticated Live Dashboard UI in Isolated Browser (`PARTIAL`):** Isolated headless browser QA verified all `7` pages in guest/public/guarded states cleanly (`0` console/network errors, `0` horizontal overflow), while live authenticated admin dashboard/checkout interactive state requires your own authenticated browser session (`mahinncs0491@gmail.com`) due to browser session isolation. Admin role promotion and audit logging were verified server-side.
2. **Real Payment Gateway Intentionally Disabled:** `store_settings.online_payment_enabled` is locked to `false`; no Supabase Edge Functions (`supabase/functions/`) exist because all simulation and order pricing logic runs inside PostgreSQL RPCs.
3. **Catalog Storage Images:** `product-images` bucket contains `0` uploaded custom objects; catalog entries render seeded image URLs / SVG fallbacks cleanly until admins upload assets.
4. **No Standalone Mobile Hamburger Drawer:** Mobile header navigation uses responsive two-row flex wrapping at `<= 420px–768px` instead of a collapsible hamburger drawer, keeping all navigation actions visible without horizontal overflow.
