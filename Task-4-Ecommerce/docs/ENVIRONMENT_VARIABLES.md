# AromaByte — Environment Variables & Runtime Config Reference

AromaByte uses **zero server-side Node runtime dependencies in production** (static frontend + hosted Supabase PostgreSQL/Auth/Storage). Configuration splits cleanly between **public browser-safe settings** and **server/CLI-only variables**.

---

## 1. Frontend Runtime Config (`js/config.js` / `js/config.example.js`)

In the browser, `loadRuntimeConfig()` in [`js/config.js`](../js/config.js) resolves configuration in this order:
1. `globalThis.__AROMABYTE_CONFIG__` (recommended hook for hosted static deployments if injecting public settings dynamically).
2. `./config.local.js` (gitignored) when `?local_config=1` is present in URL (persisted in `localStorage` under `aromabyte_use_local_config` until `?local_config=0`).
3. Fallback: [`js/config.example.js`](../js/config.example.js) (`enableSupabase: false` demo fallback mode).

### Fields Inside `AROMABYTE_CONFIG`
| Key | Required | Public? | Default / Example | Description |
|---|---|---|---|---|
| `supabaseUrl` | Yes (Live) | **Yes** | `https://<project-ref>.supabase.co` | Supabase project HTTPS API URL |
| `supabasePublishableKey` | Yes (Live) | **Yes** | `sb_publishable_...` | Supabase Publishable / Anon key only. **Never** pass `sb_secret_` or `service_role` keys (`supabase-client.js` actively rejects them) |
| `store.brandName` | Yes | Yes | `'AromaByte'` | Brand label |
| `store.baseCurrency` | Yes | Yes | `'BDT'` | Canonical catalog currency matching PostgreSQL `products.base_currency` |
| `store.supportedCurrencies` | Yes | Yes | `['BDT', 'USD']` | Enabled display/checkout currencies |
| `store.domesticCountryCode` | Yes | Yes | `'BD'` | Country routed to domestic zones & BDT defaults |
| `features.enableSupabase` | Yes | Yes | `false` (`example`) / `true` (live) | Enables live Supabase Auth, DB, Storage, and RPC calls |
| `features.onlinePaymentMode` | Yes | Yes | `'sandbox'` | Informational mode flag; server enforces `store_settings.online_payment_enabled = false` |

---

## 2. Backend, CLI & Reference Variables ([`.env.example`](../.env.example))

These variables document CLI/future server deployments. **Never commit `.env` or put `SUPABASE_SERVICE_ROLE_KEY` into `js/` files.**

| Variable Name | Scope | Default / Format | Purpose |
|---|---|---|---|
| `SUPABASE_URL` | Frontend / CLI / Server | `https://<project-ref>.supabase.co` | Target Supabase project endpoint |
| `SUPABASE_PUBLISHABLE_KEY` | Frontend / CLI | `sb_publishable_...` | Public client key protected by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server / Admin SQL ONLY** | `sb_secret_...` / JWT *(unassigned in repo)* | Bypasses RLS for privileged scripts or future Edge Functions (`server_confirm_online_payment`) |
| `STORE_BASE_CURRENCY` | Reference | `BDT` | Matches seeded PostgreSQL base prices in poisha (`100` poisha = `৳1.00`) |
| `STORE_SUPPORTED_CURRENCIES` | Reference | `BDT,USD` | Supported store currencies |
| `DEFAULT_INTL_CURRENCY` | Reference | `USD` | Default non-`BD` billing currency |
| `APP_BASE_URL` | Auth Redirects | `http://localhost:5500` (local) / `https://<domain>` (prod) | Origin used for Auth redirect allow-lists |
| `PAYMENT_GATEWAY_MODE` | Simulation Guard | `sandbox` | Keeps gateway adapter in demo/sandbox mode |
| `PAYMENT_GATEWAY_PROVIDER` | Future Placeholder | `unconfigured` | Reserved for future gateway integration |
| `PAYMENT_GATEWAY_STORE_ID` | Future Secret | `your-merchant-store-id` | Reserved merchant ID (Edge Functions only) |
| `PAYMENT_GATEWAY_SECRET` | Future Secret | `your-merchant-api-secret` | Reserved merchant API secret (Edge Functions only) |
| `PAYMENT_WEBHOOK_SECRET` | Future Secret | `your-webhook-hmac-signing-secret` | Reserved webhook HMAC secret (Edge Functions only) |

### Local Server Script Variable (`scripts/serve-local.mjs`)
| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5500` | Optional local HTTP port override when running `node scripts/serve-local.mjs` |
