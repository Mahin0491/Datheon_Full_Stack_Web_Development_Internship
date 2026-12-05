# AromaByte — Production Deployment Guide

This guide covers deploying the AromaByte static frontend (`Task-4-Ecommerce`) and configuring a clean production Supabase project. **Do not deploy or alter production DNS/Supabase settings without explicit project-owner approval.**

---

## 1. Hosting Compatibility & Architecture Summary

- **Frontend Output:** Pure static HTML/CSS/ES Modules (`index.html`, `product.html`, `auth.html`, `account.html`, `checkout.html`, `orders.html`, `admin.html`, `assets/`, `css/`, `js/`). **No Node bundler (`npm run build`) or server-side runtime is required.**
- **Recommended Static Hosts (all support automatic HTTPS, custom domains, and zero-config static publishing):**
  1. **Cloudflare Pages** *(Recommended)* — Global CDN, free SSL, custom headers support, instant rollbacks, fast builds.
  2. **Netlify** — Simple drag-and-drop or GitHub deploy + `_headers` / build snippet support.
  3. **Vercel** — GitHub monorepo root-directory support (`Task-4-Ecommerce`) + clean preview deployments.
  4. **GitHub Pages** — Suitable for public static demos (requires committing a dedicated non-secret public `window.__AROMABYTE_CONFIG__` script or build artifact on a `gh-pages` branch so `enableSupabase: true` resolves without `?local_config=1`).

> **Monorepo Root Directory Note:** Because the repository (`Datheon_Full_Stack_Web_Development_Internship`) contains Tasks 1–4, set the hosting provider's **Root Directory / Publish Directory** to `Task-4-Ecommerce`.

---

## 2. Production Runtime Configuration (`enableSupabase: true`)

By default, `js/config.example.js` has `enableSupabase: false` so an unconfigured clone safely falls back without broken API calls, while local development uses gitignored `js/config.local.js` via `?local_config=1`.

For a **live HTTPS deployment**, inject the **public** production Supabase URL and publishable key (`sb_publishable_...`) cleanly without ever adding `service_role` / `sb_secret_` secrets:

### Option A — Deploy-Time `globalThis.__AROMABYTE_CONFIG__` Injection (Recommended for Cloudflare Pages / Vercel / Netlify)
Configure non-secret public environment variables in the host dashboard:
- `PUBLIC_SUPABASE_URL = https://<prod-project-ref>.supabase.co`
- `PUBLIC_SUPABASE_PUBLISHABLE_KEY = sb_publishable_...`

Because `loadRuntimeConfig()` checks `globalThis.__AROMABYTE_CONFIG__` first on every page without requiring `?local_config=1`, a simple deploy-time command inside `Task-4-Ecommerce` injects the public runtime object into the 7 static `.html` entrypoints cleanly:
```bash
node -e "const fs=require('fs'); const cfg={supabaseUrl:process.env.PUBLIC_SUPABASE_URL,supabasePublishableKey:process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY,store:{brandName:'AromaByte',baseCurrency:'BDT',supportedCurrencies:['BDT','USD'],currencyMeta:{BDT:{symbol:'৳',locale:'en-BD',minorUnit:'poisha'},USD:{symbol:'$',locale:'en-US',minorUnit:'cents'}},domesticCountryCode:'BD'},features:{enableSupabase:true,onlinePaymentMode:'sandbox'}}; const tag='<script>globalThis.__AROMABYTE_CONFIG__ = '+JSON.stringify(cfg)+';</script>'; for (const f of fs.readdirSync('.').filter(x=>x.endsWith('.html'))) { fs.writeFileSync(f, fs.readFileSync(f,'utf8').replace('</head>', tag + '\n</head>')); }"
```

*(Important: Never put `SUPABASE_SERVICE_ROLE_KEY` in any frontend deploy variable or HTML snippet.)*

---

## 3. Separate Production Supabase Project vs Reusing `aromabyte-dev`

**Recommendation:** Provision a **dedicated production Supabase project** (`aromabyte-prod`) rather than exposing `aromabyte-dev` (`ddomvruuubowwroiscwf`) directly to end-users.

**Why:**
- Isolates test/internship demo orders (`payment_transactions`, seeded test users) from live traffic.
- Prevents development migrations or experiments from risking production uptime.
- Keeps `aromabyte-dev` available as a safe staging/QA target.

### Clean Migration & Seed Sequence for a New Supabase Project (`aromabyte-prod`)
1. Create new Supabase project in `ap-southeast-2` (or nearest customer region).
2. Link CLI from `Task-4-Ecommerce`:
   ```powershell
   npx --yes supabase link --project-ref <prod-project-ref>
   npx --yes supabase db push
   ```
3. Run both idempotent seeds once via Supabase Dashboard -> SQL Editor (or `psql`):
   - `supabase/seed/001_seed_catalog.sql` (`4` categories, `20` products)
   - `supabase/seed/002_seed_multicurrency_and_shipping.sql` (`2` currencies, `6` zones, `4` methods, `12` rate rows)
4. Promote your production admin account **out-of-band via SQL Editor** after signing up normally:
   ```sql
   UPDATE public.profiles
   SET role = 'admin', updated_at = now()
   WHERE lower(email) = lower('<your-admin-email>');
   ```
5. Confirm `store_settings` stays safe:
   ```sql
   SELECT cod_enabled, demo_payments_enabled, online_payment_enabled, online_payment_mode
   FROM public.store_settings WHERE key = 'default';
   -- Expected: true, true, false, 'sandbox'
   ```

---

## 4. Supabase Auth Redirect URLs, CORS & Storage Checklist

Before opening the deployed URL:

1. **Authentication -> URL Configuration (Supabase Dashboard):**
   - **Site URL:** `https://<your-production-domain>`
   - **Additional Redirect URLs:**
     - `https://<your-production-domain>/**`
     - `https://<your-production-domain>/auth.html`
     - *(Keep `http://127.0.0.1:5500/**` and `http://localhost:5500/**` only on `aromabyte-dev`, remove localhost from `aromabyte-prod`.)*
2. **CORS & Allowed Origins:**
   - Supabase REST (`/rest/v1`), Auth (`/auth/v1`), and Storage (`/storage/v1`) handle CORS via the project's HTTPS endpoint (`Authorization` + `apikey` headers using the publishable key) without requiring manual per-origin server config, while Auth confirmation/reset redirects strictly enforce the **Site URL / Additional Redirect URLs** allow-list above.
3. **Edge Functions:**
   - **Not required for Demo Release** (`supabase/functions/` does not exist; all pricing, checkout, and simulation state transitions run in PostgreSQL RPCs).
   - When upgrading in a future milestone to live SSLCommerz/Stripe/bKash payments, deploy verified webhook Edge Functions via `supabase functions deploy` + `supabase secrets set SUPABASE_SERVICE_ROLE_KEY=... PAYMENT_WEBHOOK_SECRET=...` so only the server invokes `server_confirm_online_payment()`.
4. **Storage (`product-images` bucket):**
   - Created automatically by Migration `002` (`public = true`, `5 MB` cap, JPEG/PNG/WebP). Admins can upload product imagery directly from `admin.html`.
5. **Security Headers & HTTPS:**
   - Ensure the static host enforces HTTPS redirect, sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and excludes `.env`, `scripts/`, `tests/`, and `supabase/` from public web routing if desired (e.g., via host ignore rules).
6. **Point-in-Time Recovery (PITR) / Backups:**
   - Hosted free-tier Supabase has `pitr_enabled = false`. Enable daily Pro PITR or schedule external `pg_dump` backups via [`scripts/backup-and-validate-pg17.ps1`](../scripts/backup-and-validate-pg17.ps1) before schema updates.

---

## 5. Rollback Procedure

- **Frontend Rollback:** In Cloudflare Pages / Netlify / Vercel, click **Rollback to previous deployment** (instant zero-downtime switch).
- **Database Rollback:** Restore from the verified external PG `17.12` logical dump in `E:\Backups\aromabyte-dev\...` after validating `SHA256_MANIFEST.csv`, rather than dropping production columns in-place without a backup.
