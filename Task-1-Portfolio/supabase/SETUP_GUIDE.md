# Supabase Setup & Administrator Guide (Phase 1.2.3)

This guide walks you through setting up your dedicated Supabase project, executing the database migration, creating your administrator account, and verifying that your Row Level Security (RLS) policies and PostgreSQL table grants are active and secure.

> [!CAUTION]
> **API Key Safety:**
> - **Publishable Key** (`sb_publishable_...` or legacy `anon` key): Safe to use in browser frontend JavaScript. It identifies your project and is restricted by PostgreSQL table privileges and Row Level Security (RLS).
> - **Secret Key** (`sb_secret_...` or legacy `service_role` key): **NEVER** expose this in frontend code, GitHub repositories, or chat prompts. It bypasses all RLS policies and grants full superuser access to your database.

> [!NOTE]
> **Project Scope & Privacy Notice:**
> - **Dedicated Supabase Project:** This migration is designed for a dedicated Supabase project for your portfolio.
> - **Public Profile Privacy:** The `site_profile` table is publicly readable by design. Store only public professional contact information. **Never** store private administrative or account recovery email addresses in `site_profile.email`.

---

## Step 1: Create a Supabase Account & Project

1. Go to [supabase.com](https://supabase.com) and click **Sign In** or **Start your project**.
2. Sign in with GitHub or your email.
3. In the Supabase Dashboard, click **New Project**.
4. Configure your project:
   - **Name**: e.g. `Portfolio-CMS`
   - **Database Password**: Choose a strong password and save it securely in a password manager.
   - **Region**: Choose the region closest to your target audience (e.g. `ap-southeast-1` Singapore or `eu-central-1` Frankfurt).
   - **Pricing Plan**: Free Tier is ideal for personal portfolio sites.
5. Click **Create new project** and wait 1–2 minutes while Supabase provisions your PostgreSQL database.

---

## Step 2: Execute the Database Migration

1. In your Supabase Dashboard sidebar, click on the **SQL Editor** (the `>_` icon).
2. Click **+ New Query**.
3. Open [`supabase/migrations/001_initial_schema.sql`](file:///e:/DATHEON%20InternShip/Task-1-Portfolio/supabase/migrations/001_initial_schema.sql) from this project workspace.
4. Copy the entire contents of `001_initial_schema.sql` and paste them into the Supabase SQL Editor.
5. Click **Run** (or press `Ctrl+Enter` / `Cmd+Enter`).
6. You should see a success message: `Success. No rows returned` or similar execution status.
7. Navigate to **Table Editor** in the left sidebar to confirm all 10 tables are present:
   - `admin_users`
   - `site_profile`
   - `site_settings`
   - `projects`
   - `skills`
   - `experiences`
   - `achievements`
   - `social_links`
   - `contact_info`
   - `contact_messages`

---

## Step 3: Create Your Administrator Account

1. In the left sidebar, click on **Authentication** (the user/lock icon) and choose **Users**.
2. Click **Add User** $\to$ **Create User**.
3. Enter:
   - **Email**: Your administrator email (e.g. `admin@example.com` or your personal email).
   - **Password**: A strong administrator password.
   - **Auto-confirm User**: Check this option so you can log in immediately without waiting for an email confirmation link.
4. Click **Create User**.
5. Once created, find your user in the list and copy the **User UID** (a UUID like `e8a3b827-0123-4567-89ab-cdef01234567`).

---

## Step 4: Authorize Your Admin Account in PostgreSQL

Now link your newly created authentication account to `public.admin_users`.

1. Go back to the **SQL Editor** in the Supabase Dashboard.
2. Click **+ New Query**.
3. Paste the following SQL query, replacing `<YOUR_USER_UID_HERE>` with the UUID you copied in Step 3:

```sql
-- Authorize your account as a CMS administrator
INSERT INTO public.admin_users (user_id)
VALUES ('<YOUR_USER_UID_HERE>')
ON CONFLICT (user_id) DO NOTHING;
```

*Example:*
```sql
INSERT INTO public.admin_users (user_id)
VALUES ('e8a3b827-0123-4567-89ab-cdef01234567')
ON CONFLICT (user_id) DO NOTHING;
```

4. Click **Run**.
5. Verify that your user is listed by running:

```sql
SELECT 
  a.user_id,
  u.email,
  a.created_at
FROM public.admin_users a
JOIN auth.users u ON a.user_id = u.id;
```

You should see 1 row returned with your email address.

---

## Step 5: How to Manage Additional Administrators

In this initial CMS version, administrator management cannot be performed through the frontend API. It must be managed directly via the SQL Editor:

### Adding a Second Administrator:
1. Create the second user under **Authentication** $\to$ **Users**.
2. Copy their User UID.
3. In the SQL Editor, execute:
   ```sql
   INSERT INTO public.admin_users (user_id)
   VALUES ('<SECOND_USER_UID>')
   ON CONFLICT (user_id) DO NOTHING;
   ```

### Preventing Accidental Admin Lockout:
Before removing an administrator, always check that at least one other active administrator remains:
```sql
-- Check total active administrators
SELECT COUNT(*) FROM public.admin_users;

-- Safe deletion: only delete if more than 1 admin exists
DELETE FROM public.admin_users
WHERE user_id = '<UID_TO_REMOVE>'
  AND (SELECT COUNT(*) FROM public.admin_users) > 1;
```

---

## Step 6: Verify Security & Table Grants

> [!NOTE]
> **Understanding Permission Errors vs. General Errors:**  
> - **Expected Security Block (SQLSTATE 42501):** When an anonymous visitor queries `admin_users` or `contact_messages`, PostgreSQL returns error code `42501` (`insufficient_privilege` / permission denied). This is the **only acceptable proof of PostgreSQL privilege enforcement**.
> - **Generic 401 / 403 or Unexpected Errors (FAIL/WARN):** A generic HTTP 401 or 403 without an explicit SQLSTATE `42501` or permission-denied message (such as an invalid API key, CORS error, network drop, or server issue) is **not** valid privilege enforcement and will be flagged as `[FAIL]`.
> - **Filtered Public Tables (`projects`, `site_settings`):** Public queries succeed without errors, but RLS policies filter out drafts and private settings (resulting in clean subsets, 0 drafts leaked).

### Method 1: Verify Table-Level RLS Activation in SQL Editor
Run this query in the SQL Editor to verify that Row Level Security (RLS) is active across all 10 portfolio tables:

```sql
SELECT
  tablename,
  rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'admin_users',
    'site_profile',
    'site_settings',
    'projects',
    'skills',
    'experiences',
    'achievements',
    'social_links',
    'contact_info',
    'contact_messages'
  )
ORDER BY tablename;
```

*Expected Output & Verification Rules:*
- Exactly 10 rows should be returned.
- Every row must show `rowsecurity = true`.
- If fewer than 10 rows are returned, investigate whether all migration tables were created in Step 2.
- If any row shows `false`, RLS is not enabled on that project table.
- Clarify/Note: This query verifies table-level RLS activation (that RLS is turned on), not the correctness of every individual policy. Comprehensive policy testing is performed in Method 2 and Method 3 below.

---

### Method 2: Beginner-Friendly Browser DevTools Verification

You can run the entire automated security audit right inside your browser console (Chrome, Edge, Firefox, or Safari).

1. Open a blank browser tab (or any web page) and press `F12` (or `Ctrl+Shift+I` / `Cmd+Option+I`) to open **Developer Tools**.
2. Click on the **Console** tab.
3. Copy and paste the script below, updating your **`SUPABASE_URL`**, **`SUPABASE_PUBLISHABLE_KEY`**, **`ADMIN_EMAIL`**, and **`ADMIN_PASSWORD`**:

```javascript
// ==============================================================================
// Supabase Security & Permissions Verification Script (Phase 1.2.3)
// Run directly in the Browser DevTools Console
// ==============================================================================
(async function runSecurityAudit() {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');

  // Replace with your project credentials
  const SUPABASE_URL = 'https://<your-project-ref>.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = '<your-publishable-key>'; // sb_publishable_... or anon key
  const ADMIN_EMAIL = 'admin@example.com';
  const ADMIN_PASSWORD = 'your-secure-password';

  const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  console.log("%c=== SUPABASE SECURITY VERIFICATION SUITE ===", "font-weight: bold; font-size: 14px; color: #3ecf8e;");

  // Strict check: Accept PASS ONLY for verified PostgreSQL SQLSTATE 42501 (insufficient_privilege)
  // Generic 401/403 (invalid API key, CORS, network errors) do NOT qualify as security enforcement.
  function isPermissionDenied(err) {
    if (!err) return false;
    if (err.code === '42501') return true;
    if (err.message && typeof err.message === 'string') {
      const msg = err.message.toLowerCase();
      if (msg.includes('permission denied') || msg.includes('insufficient privilege') || msg.includes('insufficient_privilege')) {
        return true;
      }
    }
    return false;
  }

  // ----------------------------------------------------------------------------
  // PART 1: ADMINISTRATOR ACCESS CHECKS
  // ----------------------------------------------------------------------------
  console.log("\n--- PART 1: Testing Administrator Access ---");

  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD
  });

  if (authError) {
    console.error(`[FAIL] Admin authentication failed: ${authError.message} (Status: ${authError.status || 'N/A'})`);
    console.warn("Please verify that your admin user was created under Authentication -> Users.");
    return;
  }
  if (!authData?.user) {
    console.error("[FAIL] Authentication returned no user session.");
    return;
  }
  console.log(`%c[PASS]%c Authenticated as Admin UID: ${authData.user.id}`, "color: #22c55e; font-weight: bold;", "");

  // Admin Check 1: Distinguish authenticated user vs authorized admin
  const { data: adminRecord, error: adminErr } = await supabase
    .from('admin_users')
    .select('user_id, created_at');

  if (adminErr) {
    console.error(`[FAIL] Error querying admin_users table: ${adminErr.message} (Code: ${adminErr.code || 'N/A'})`);
  } else if (!adminRecord || adminRecord.length === 0) {
    console.warn("[WARN] Account is authenticated with Supabase Auth, but UID is NOT authorized in public.admin_users (is_admin() evaluates to FALSE). Please execute Step 4 in SETUP_GUIDE.md.");
  } else {
    console.log(`%c[PASS]%c Admin confirmed authorized in public.admin_users (${adminRecord.length} record found matching UID)`, "color: #22c55e; font-weight: bold;", "");
  }

  // Admin Check 2: Admin can read draft projects
  const { data: allProjects, error: projErr } = await supabase
    .from('projects')
    .select('id, title, status');

  if (projErr) {
    console.error(`[FAIL] Admin projects query failed: ${projErr.message} (Code: ${projErr.code || 'N/A'})`);
  } else {
    const totalCount = (allProjects || []).length;
    const drafts = (allProjects || []).filter(p => p.status === 'draft');
    console.log(`%c[PASS]%c Admin can view all projects: ${totalCount} total (${drafts.length} drafts visible to admin)`, "color: #22c55e; font-weight: bold;", "");
  }

  // Admin Check 3: Admin can read contact_messages
  const { data: adminMsgs, error: msgErr } = await supabase
    .from('contact_messages')
    .select('id, sender_name, created_at');

  if (msgErr) {
    console.error(`[FAIL] Admin contact_messages query failed: ${msgErr.message} (Code: ${msgErr.code || 'N/A'})`);
  } else {
    console.log(`%c[PASS]%c Admin can read visitor contact_messages (${(adminMsgs || []).length} messages found)`, "color: #22c55e; font-weight: bold;", "");
  }

  // ----------------------------------------------------------------------------
  // PART 2: ANONYMOUS VISITOR RESTRICTIONS
  // ----------------------------------------------------------------------------
  console.log("\n--- PART 2: Testing Anonymous Visitor Protection ---");

  // Step 2a: Explicitly sign out and confirm session is cleared
  const { error: signOutErr } = await supabase.auth.signOut();
  if (signOutErr) {
    console.error(`[FAIL] signOut() encountered an error: ${signOutErr.message}`);
    return;
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData?.session) {
    console.error("[FAIL] Admin session was not cleared after signOut(). Aborting anonymous tests to prevent false positives.");
    return;
  }
  console.log("[PASS] Session successfully cleared. Client confirmed in anonymous role (anon).");

  // Anon Check 1: Anon reading admin_users MUST be rejected with verified SQLSTATE 42501
  const { data: anonAdmins, error: anonAdminErr } = await supabase
    .from('admin_users')
    .select('*');

  if (isPermissionDenied(anonAdminErr)) {
    console.log(`%c[PASS]%c Anonymous access to admin_users blocked by PostgreSQL grants as expected (SQLSTATE 42501 / "${anonAdminErr.message}")`, "color: #22c55e; font-weight: bold;", "");
  } else if (anonAdminErr) {
    console.error(`[FAIL] Unexpected error querying admin_users (expected SQLSTATE 42501 permission denied, got message: "${anonAdminErr.message}", code: "${anonAdminErr.code || 'none'}", status: ${anonAdminErr.status || 'N/A'})`);
  } else {
    console.error("[FAIL] Security Breach: Anonymous user was able to query admin_users without permission error!", anonAdmins);
  }

  // Anon Check 2: Anon reading contact_messages MUST be rejected with verified SQLSTATE 42501
  const { data: anonMsgs, error: anonMsgErr } = await supabase
    .from('contact_messages')
    .select('*');

  if (isPermissionDenied(anonMsgErr)) {
    console.log(`%c[PASS]%c Anonymous access to contact_messages blocked by PostgreSQL grants as expected (SQLSTATE 42501 / "${anonMsgErr.message}")`, "color: #22c55e; font-weight: bold;", "");
  } else if (anonMsgErr) {
    console.error(`[FAIL] Unexpected error querying contact_messages (expected SQLSTATE 42501 permission denied, got message: "${anonMsgErr.message}", code: "${anonMsgErr.code || 'none'}", status: ${anonMsgErr.status || 'N/A'})`);
  } else {
    console.error("[FAIL] Security Breach: Anonymous user was able to query contact_messages without permission error!", anonMsgs);
  }

  // Anon Check 3: Anon reading projects MUST succeed for published, but return ZERO drafts
  const { data: publicProjects, error: publicProjErr } = await supabase
    .from('projects')
    .select('id, title, status');

  if (publicProjErr) {
    console.error(`[FAIL] Anonymous query on public projects failed: ${publicProjErr.message} (Code: ${publicProjErr.code || 'N/A'})`);
  } else {
    const published = (publicProjects || []).filter(p => p.status === 'published');
    const leakedDrafts = (publicProjects || []).filter(p => p.status === 'draft');

    if (leakedDrafts.length > 0) {
      console.error(`[FAIL] Security Leak: Anonymous user saw ${leakedDrafts.length} draft project(s)!`);
    } else {
      console.log(`%c[PASS]%c Anonymous user can read published projects (${published.length} visible) and zero drafts (0 drafts leaked)`, "color: #22c55e; font-weight: bold;", "");
    }
  }

  // Anon Check 4: Anon reading site_settings MUST only see is_public = true (zero private settings leaked)
  const { data: publicSettings, error: settingsErr } = await supabase
    .from('site_settings')
    .select('setting_key, is_public');

  if (settingsErr) {
    console.error(`[FAIL] Anonymous query on site_settings failed: ${settingsErr.message} (Code: ${settingsErr.code || 'N/A'})`);
  } else {
    const leakedPrivate = (publicSettings || []).filter(s => s.is_public === false);
    if (leakedPrivate.length > 0) {
      console.error(`[FAIL] Security Leak: Anonymous user saw ${leakedPrivate.length} private setting(s)!`);
    } else {
      console.log(`%c[PASS]%c Anonymous user sees ${(publicSettings || []).length} public setting(s) and zero private settings (0 private settings leaked)`, "color: #22c55e; font-weight: bold;", "");
    }
  }

  console.log("\n%c=== SECURITY VERIFICATION COMPLETE ===", "font-weight: bold; font-size: 14px; color: #3ecf8e;");
})();
```

4. Press `Enter`. You should see green `[PASS]` messages for all tests.

---

### Method 3: Standalone Test HTML Page (Alternative)

If you prefer not to use the developer console, you can create a temporary file named `test-security.html` in your project folder, open it in any browser, and enter your credentials:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Supabase Security Verification</title>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
  <style>
    body { font-family: sans-serif; max-width: 700px; margin: 40px auto; background: #0f172a; color: #f8fafc; padding: 20px; }
    input { width: 100%; padding: 8px; margin: 8px 0 16px; background: #1e293b; border: 1px solid #475569; color: #fff; border-radius: 4px; box-sizing: border-box; }
    button { padding: 10px 20px; background: #3ecf8e; color: #0f172a; border: none; font-weight: bold; border-radius: 4px; cursor: pointer; }
    pre { background: #1e293b; padding: 16px; border-radius: 6px; overflow-x: auto; font-size: 13px; line-height: 1.5; }
    .pass { color: #4ade80; }
    .fail { color: #f87171; }
  </style>
</head>
<body>
  <h2>Supabase Security Verification Suite</h2>
  <label>Project URL:</label>
  <input id="url" type="text" placeholder="https://<project-ref>.supabase.co">
  <label>Publishable Key (sb_publishable_... or anon key):</label>
  <input id="key" type="text" placeholder="sb_publishable_...">
  <label>Admin Email:</label>
  <input id="email" type="email" placeholder="admin@example.com">
  <label>Admin Password:</label>
  <input id="password" type="password" placeholder="••••••••">
  <button id="runBtn">Run Verification</button>
  <h3>Results:</h3>
  <pre id="log">Ready to test...</pre>

  <script>
    document.getElementById('runBtn').addEventListener('click', async () => {
      const logEl = document.getElementById('log');
      logEl.textContent = "Starting verification...\n";
      const log = (msg, status = '') => {
        logEl.textContent += (status ? `[${status}] ` : '') + msg + "\n";
      };

      const url = document.getElementById('url').value.trim();
      const key = document.getElementById('key').value.trim();
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value.trim();

      if (!url || !key || !email || !password) {
        log("Please fill in all 4 fields.", "FAIL");
        return;
      }

      function isPermissionDenied(err) {
        if (!err) return false;
        if (err.code === '42501') return true;
        if (err.message && typeof err.message === 'string') {
          const msg = err.message.toLowerCase();
          if (msg.includes('permission denied') || msg.includes('insufficient privilege') || msg.includes('insufficient_privilege')) {
            return true;
          }
        }
        return false;
      }

      const client = window.supabase.createClient(url, key);

      // Part 1: Admin
      log("--- Testing Administrator Access ---");
      const { data: authData, error: authErr } = await client.auth.signInWithPassword({ email, password });
      if (authErr) {
        log("Admin sign-in failed: " + authErr.message + " (Status: " + (authErr.status || 'N/A') + ")", "FAIL");
        return;
      }
      if (!authData?.user) {
        log("Admin authentication returned no user session.", "FAIL");
        return;
      }
      log("Admin authenticated successfully (UID: " + authData.user.id + ")", "PASS");

      const { data: adminRecord, error: adminErr } = await client.from('admin_users').select('user_id');
      if (adminErr) log("Error reading admin_users: " + adminErr.message, "FAIL");
      else if (!adminRecord || adminRecord.length === 0) log("Authenticated with Supabase Auth, but UID is NOT authorized in admin_users table (Step 4 needed)", "WARN");
      else log("Admin confirmed authorized in admin_users (" + adminRecord.length + " row)", "PASS");

      const { data: allProjects, error: projErr } = await client.from('projects').select('id, title, status');
      if (projErr) log("Projects query failed: " + projErr.message, "FAIL");
      else {
        const drafts = (allProjects || []).filter(p => p.status === 'draft');
        log("Admin can read all projects (" + (allProjects || []).length + " total, " + drafts.length + " drafts visible)", "PASS");
      }

      // Part 2: Anonymous
      log("\n--- Testing Anonymous Restrictions ---");
      const { error: signOutErr } = await client.auth.signOut();
      if (signOutErr) {
        log("signOut() failed: " + signOutErr.message, "FAIL");
        return;
      }

      const { data: sessionData } = await client.auth.getSession();
      if (sessionData?.session) {
        log("Session not cleared after signOut. Aborting anonymous tests.", "FAIL");
        return;
      }
      log("Session cleared. Operating in anonymous role.", "PASS");

      const { error: anonAdminErr } = await client.from('admin_users').select('*');
      if (isPermissionDenied(anonAdminErr)) log("Anonymous access to admin_users blocked as expected (SQLSTATE 42501)", "PASS");
      else if (anonAdminErr) log("Unexpected error reading admin_users (expected SQLSTATE 42501, got: " + anonAdminErr.message + " [Code: " + (anonAdminErr.code || 'none') + "])", "FAIL");
      else log("Security Breach: Anonymous read of admin_users was NOT blocked!", "FAIL");

      const { error: anonMsgErr } = await client.from('contact_messages').select('*');
      if (isPermissionDenied(anonMsgErr)) log("Anonymous access to contact_messages blocked as expected (SQLSTATE 42501)", "PASS");
      else if (anonMsgErr) log("Unexpected error reading contact_messages (expected SQLSTATE 42501, got: " + anonMsgErr.message + " [Code: " + (anonMsgErr.code || 'none') + "])", "FAIL");
      else log("Security Breach: Anonymous read of contact_messages was NOT blocked!", "FAIL");

      const { data: anonProjects, error: anonProjErr } = await client.from('projects').select('id, title, status');
      if (anonProjErr) log("Anonymous projects query failed: " + anonProjErr.message, "FAIL");
      else {
        const anonDrafts = (anonProjects || []).filter(p => p.status === 'draft');
        if (anonDrafts.length > 0) log("Security Leak: Anonymous user saw drafts!", "FAIL");
        else log("Anonymous user sees published projects (" + (anonProjects || []).length + ") and 0 drafts", "PASS");
      }

      const { data: anonSettings, error: anonSetErr } = await client.from('site_settings').select('setting_key, is_public');
      if (anonSetErr) log("Anonymous settings query failed: " + anonSetErr.message, "FAIL");
      else {
        const leakedPrivate = (anonSettings || []).filter(s => s.is_public === false);
        if (leakedPrivate.length > 0) log("Security Leak: Anonymous user saw private settings!", "FAIL");
        else log("Anonymous user sees " + (anonSettings || []).length + " public settings and 0 private settings", "PASS");
      }

      log("\n=== Verification Finished ===");
    });
  </script>
</body>
</html>
```

---

## Step 7: Verify Supabase Storage Setup

1. In the Supabase Dashboard sidebar, click **Storage**.
2. Confirm the two buckets exist:
   - `portfolio-media` (Public Bucket, 5 MB limit)
   - `portfolio-resume` (Public Bucket, 10 MB limit)
3. If you need to create them manually in the Dashboard:
   - Click **New Bucket**.
   - Name: `portfolio-media`, toggle **Public bucket** to `ON`, File size limit: `5MB`, Allowed MIME types: `image/jpeg, image/png, image/webp` (do **not** include `image/svg+xml`).
   - Click **New Bucket**.
   - Name: `portfolio-resume`, toggle **Public bucket** to `ON`, File size limit: `10MB`, Allowed MIME types: `application/pdf`.

---

## Step 8: How to Retrieve Your Project API Credentials (for Phase 2)

When ready for the upcoming frontend and CMS phases:
1. Go to **Project Settings** (gear icon at the bottom of the sidebar) $\to$ **API**.
2. Find:
   - **Project URL**: `https://<your-project-ref>.supabase.co`
   - **Publishable Key**: `sb_publishable_...` (or legacy `anon` public key).
3. Keep these handy for the upcoming CMS and frontend integration phases.
