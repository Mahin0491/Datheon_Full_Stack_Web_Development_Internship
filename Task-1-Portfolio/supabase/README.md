# Supabase Database Architecture & Security Guide (Phase 1.2.2)

This directory contains the database migration scripts, configuration, and setup guides for the portfolio website's PostgreSQL backend powered by **Supabase**.

---

## 1. Directory Structure

```text
supabase/
├── migrations/
│   └── 001_initial_schema.sql  # Complete idempotent PostgreSQL schema, RLS policies, grants & seed data
├── README.md                   # Schema overview, architecture & security model documentation
└── SETUP_GUIDE.md              # Step-by-step Supabase console & admin setup guide
```

---

## 2. Database Schema Overview

The database is built on top of **PostgreSQL 15+** and structured into 10 purpose-built tables in the `public` schema.

> [!IMPORTANT]
> **Project Scope & Privacy Notice:**
> - **Dedicated Supabase Project:** This migration is designed for a dedicated Supabase project for your portfolio.
> - **Public Profile Privacy:** The `site_profile` table is publicly readable by design. Store only public professional contact information. **Never** store private administrative, personal recovery, or internal email addresses in `site_profile.email`.

| Table | Purpose | Primary Key | Public (`anon`) Access | Authenticated Access |
| :--- | :--- | :--- | :--- | :--- |
| `public.admin_users` | Maps authorized administrator accounts to `auth.users` | `user_id` (UUID $\to$ `auth.users`) | **NO ACCESS** (No table grants) | Read own record only (`user_id = auth.uid()`) |
| `public.site_profile` | Main biographical profile, title, bio, and resume path | `id` (UUID, Singleton) | **SELECT** (All) | Full CRUD (`is_admin()`) |
| `public.site_settings` | Dynamic site configurations stored as JSONB | `id` (UUID) | **SELECT** (`is_public = true`) | Full CRUD (`is_admin()`) |
| `public.projects` | Project showcase with tags, descriptions, and URLs | `id` (UUID, Unique `slug`) | **SELECT** (`status = 'published'`) | Full CRUD (`is_admin()`) |
| `public.skills` | Technical skills grouped by category | `id` (UUID) | **SELECT** (`status = 'published'`) | Full CRUD (`is_admin()`) |
| `public.experiences` | Timeline milestones (Education, Hackathons, Organizations) | `id` (UUID) | **SELECT** (`status = 'published'`) | Full CRUD (`is_admin()`) |
| `public.achievements` | Certificates, honors, and competition awards | `id` (UUID) | **SELECT** (`status = 'published'`) | Full CRUD (`is_admin()`) |
| `public.social_links` | Social profiles (GitHub, LinkedIn, Email) | `id` (UUID) | **SELECT** (`is_visible = true`) | Full CRUD (`is_admin()`) |
| `public.contact_info` | Direct contact items displayed on the site | `id` (UUID) | **SELECT** (`is_visible = true`) | Full CRUD (`is_admin()`) |
| `public.contact_messages` | Visitor inquiries submitted through the contact form | `id` (UUID) | **INSERT** (Strict validation) | Full CRUD (`is_admin()`) |

---

## 3. Explicit Database Grants & Least Privilege

In PostgreSQL, **table privileges are evaluated before Row Level Security (RLS)**. If a role lacks table-level privileges, RLS policies are never reached, and PostgreSQL immediately raises a permission-denied error (SQLSTATE `42501`).

### Narrowed Object-Level Privilege Reset from PUBLIC, anon, and authenticated
In PostgreSQL, `PUBLIC` is a pseudo-role representing every database role. If any default privileges were granted to `PUBLIC`, revoking privileges from only `anon` and `authenticated` would still allow roles to inherit those permissions. 

To enforce strict defense-in-depth, [001_initial_schema.sql](migrations/001_initial_schema.sql) explicitly revokes all privileges on all 10 project-owned tables and 2 project functions from **`PUBLIC, anon, authenticated`** before applying the minimal required grants:

```sql
REVOKE ALL ON TABLE 
  public.admin_users,
  public.site_profile,
  public.site_settings,
  public.projects,
  public.skills,
  public.experiences,
  public.achievements,
  public.social_links,
  public.contact_info,
  public.contact_messages
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_updated_at() FROM PUBLIC, anon, authenticated;
```

This ensures that:
1. No role inherits ambient or default table permissions via `PUBLIC`.
2. Revocations are strictly scoped to project-owned objects, avoiding unintended impacts on unrelated extensions or pre-existing tables in shared databases.

### Public Visitor Role (`anon`)
- **Schema Usage**: `GRANT USAGE ON SCHEMA public TO anon;`
- **Table Reads**: `GRANT SELECT` only on `site_profile`, `site_settings`, `projects`, `skills`, `experiences`, `achievements`, `social_links`, and `contact_info`.
- **Form Submissions**: `GRANT INSERT ON public.contact_messages TO anon;`
- **Zero Access to Administration**: `anon` has **zero** table grants on `admin_users` and cannot `SELECT`, `UPDATE`, or `DELETE` from `contact_messages`. Any attempt to query these tables returns an immediate SQLSTATE `42501` permission error.
- **Function Execution (`public.is_admin()`)**: `GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;` is provided as defense-in-depth. Because `is_admin()` checks `user_id = auth.uid()` and `auth.uid()` is `NULL` for anonymous sessions, the function safely returns `FALSE` without leaking any table information or allowing privilege escalation.

### Authenticated User Role (`authenticated`)
- **Schema Usage**: `GRANT USAGE ON SCHEMA public TO authenticated;`
- **Admin Verification**: `GRANT SELECT ON public.admin_users TO authenticated;` (RLS further restricts each user to viewing only their own row).
- **Zero API Modification on Admin List**: Authenticated users have **no `INSERT`, `UPDATE`, or `DELETE` grants** on `admin_users`. Admins can only be managed via the Supabase SQL Editor.
- **Content CRUD**: `GRANT SELECT, INSERT, UPDATE, DELETE` on content tables, strictly filtered by `public.is_admin()` RLS policies.

---

## 4. Hardened Administrator Management & Policy Separation

### Separated Public and Admin SELECT Policies
Public and Administrator `SELECT` policies are cleanly separated across all content tables:

1. **Public Policy (`TO anon, authenticated`)**:
   Checks only public criteria (e.g. `status = 'published'` or `is_visible = TRUE`).
   - Anonymous visitors **never** invoke `public.is_admin()`.
   - Eliminates function permission overhead and avoids unnecessary subqueries on public page visits.
   - Leverages indexed columns (`idx_projects_status_order`, etc.) directly.

2. **Administrator Policy (`TO authenticated`)**:
   Evaluates `public.is_admin()` exclusively for authenticated CMS users, enabling administrators to view draft projects, hidden social links, and private site settings.

### Administrative Guarantees:
1. **No API-Level Admin Registration**:  
   There are **zero INSERT or DELETE policies** on `public.admin_users`. Neither anonymous visitors nor authenticated non-admins can insert themselves or anyone else into `admin_users` via the Supabase API.
2. **Read-Only Self Verification**:  
   The single RLS policy on `admin_users` permits authenticated users to read only their own row:
   ```sql
   CREATE POLICY "Authenticated users can read own admin record"
     ON public.admin_users
     FOR SELECT
     TO authenticated
     USING (user_id = auth.uid());
   ```
3. **Manual SQL Editor Authorization**:  
   Adding or removing administrators is strictly an internal database operation executed through the Supabase SQL Editor.
4. **Secure `is_admin()` Helper Function**:
   ```sql
   CREATE OR REPLACE FUNCTION public.is_admin()
   RETURNS BOOLEAN
   LANGUAGE sql
   STABLE
   SECURITY DEFINER
   SET search_path = public, auth, pg_temp
   AS $$
     SELECT EXISTS (
       SELECT 1
       FROM public.admin_users
       WHERE user_id = auth.uid()
     );
   $$;
   ```
   - `SECURITY DEFINER`: Runs with elevated privileges to check `admin_users`.
   - `STABLE`: Enables Postgres query optimizer caching during multiple evaluations in a single query.
   - `SET search_path = public, auth, pg_temp`: Hardens against search_path injection vulnerabilities.
   - **Non-recursive**: Avoids infinite loop errors because the policy on `admin_users` does not call `is_admin()`.

---

## 5. Storage Security & MIME Type Hardening

Two dedicated buckets are provisioned in Supabase Storage:

1. **`portfolio-media` (Public Bucket, 5 MB limit)**
   - **Allowed MIME types:** `image/jpeg`, `image/png`, `image/webp`.
   - **Security Note on SVG:** `image/svg+xml` was **intentionally removed**. SVG files can embed `<script>` tags, XML External Entity (XXE) payloads, or HTML elements, creating Stored Cross-Site Scripting (XSS) risks when rendered directly in browsers.
   - **Public Access:** Anyone can view profile photos, project previews, and badge icons.
   - **Admin Access:** Only users verified by `public.is_admin()` can upload, overwrite, or delete media files.

2. **`portfolio-resume` (Public Bucket, 10 MB limit)**
   - **Allowed MIME types:** `application/pdf`.
   - **Public Access:** Visitors can view and download `resume.pdf`.
   - **Admin Access:** Only administrators can upload or replace the résumé.

---

## 6. Contact Form Anti-Spam Roadmap

### Current RLS Protection:
The database migration enforces strict data format and length constraints at the RLS level:
- `sender_name`: 2 to 100 characters.
- `sender_email`: Valid email format via regex (`^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$`), up to 255 characters.
- `message`: 5 to 5,000 characters.

> [!WARNING]
> **RLS is Not Rate Limiting:** RLS validation verifies data integrity, but it **does not prevent bot spamming**. An automated script could still submit thousands of structurally valid messages.

### Phase 2 Anti-Spam Architecture:
When integrating the contact form in Phase 2, the following multi-layer defense will be deployed:
1. **Frontend Bot Protection**: Cloudflare Turnstile or reCAPTCHA v3 invisible challenge token.
2. **Server-Side Edge Verification**: A Supabase Edge Function (`/functions/v1/submit-message`) that verifies the Turnstile token with the Cloudflare API before writing to `contact_messages`.
3. **IP-Based Throttling**: Rate-limiting message submissions (e.g. maximum 5 submissions per IP per hour).
4. **Honeypot Field**: An invisible form field designed to catch simple automated spam bots.

---

## 7. Migration Repeat-Safety: Fixed Seed UUIDs (UUIDv4-formatted)

Initial seed data repeat-safety is achieved by assigning **Fixed Seed UUIDs (UUIDv4-formatted)** — predetermined constant identifiers formatted with UUIDv4 version and variant bits:

```text
Table                 Fixed Seed UUID Strategy                      Conflict Target
---------------------------------------------------------------------------------------
site_profile          00000000-0000-4000-8000-000000000001          ON CONFLICT (is_primary)
site_settings         00000000-0000-4000-8000-000000000011..13      ON CONFLICT (setting_key)
projects              00000000-0000-4000-8000-000000000021..23      ON CONFLICT (slug)
skills (22 items)     00000000-0000-4000-8000-000000000101..122     ON CONFLICT (id)
experiences (3 items) 00000000-0000-4000-8000-000000000201..203     ON CONFLICT (id)
social_links (2 items)00000000-0000-4000-8000-000000000301..302     ON CONFLICT (id)
contact_info (2 items)00000000-0000-4000-8000-000000000401..402     ON CONFLICT (id)
```

### Deletion and Repeat-Safety Behavior:
1. **Zero Duplicate Seed Records:** Re-running `001_initial_schema.sql` 10 or 100 times results in exactly 0 duplicate rows.
2. **Never Overwrites Custom User Data:** Because every seed statement uses `DO NOTHING` (never `DO UPDATE`), any modifications made through the Admin CMS remain intact if the migration is re-applied.
3. **Seed Deletion Re-insertion Behavior:** If an administrator deliberately deletes a seed record through the CMS, re-running this migration in the future will re-insert it, because its primary key will no longer exist in the table. To permanently hide content without risk of re-insertion on migration re-runs, administrators should set `status = 'draft'` or `is_visible = FALSE`.
4. **No Overly Restrictive Constraints:** We do **not** impose artificial unique constraints like `UNIQUE (platform)` or `UNIQUE (title, organization)`. Users remain 100% free to add multiple links for the same platform or multiple experiences at the same university/company.

---

## 8. Safe Seed Data Policy

To ensure privacy and avoid publishing misleading placeholder data:
- **`site_profile`**: Name, academic details, and biography are pre-filled. However, `email` and `resume_file_path` are set to `NULL` so placeholder contact info or missing files are not published.
- **`social_links`**: URLs are left blank and flagged with `is_visible = FALSE`. They remain hidden from public visitors until the administrator fills in their verified profile links in the CMS.
- **`contact_info`**: Email is hidden (`is_visible = FALSE`), while geographic location (`Bangladesh`) is active.
- **`projects` & `skills`**: Real academic and hackathon project content (*BuildWise*, *UniClubs*, *Orbit Shift*) is seeded in `published` status.
