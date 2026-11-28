/**
 * ============================================================================
 * ADMIN AUTHENTICATION & AUTHORIZATION GUARD
 * ============================================================================
 * Handles Supabase Auth sessions (signInWithPassword, signOut, getSession,
 * onAuthStateChange) and verifies administrator membership in `public.admin_users`.
 * ============================================================================
 */

import { getSupabaseClient } from './supabase-client.js';

/**
 * Translates raw Supabase Auth errors into safe, user-friendly messages.
 * @param {unknown} error
 * @returns {string}
 */
export function formatAuthError(error) {
  const raw = error && typeof error === 'object' && 'message' in error
    ? String(error.message)
    : String(error || 'Authentication failed.');
  const lower = raw.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Invalid email or password. Please verify your credentials and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email address is not confirmed. Please confirm this account in Supabase Auth.';
  }
  if (lower.includes('too many requests') || lower.includes('rate limit')) {
    return 'Too many login attempts. Please wait a moment before trying again.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Network error while contacting Supabase. Check your connection and Project URL.';
  }
  if (lower.includes('jwt expired') || lower.includes('session_not_found')) {
    return 'Your session has expired. Please sign in again.';
  }
  return raw;
}

/**
 * Verifies whether a given user UUID is authorized in `public.admin_users`.
 * PostgreSQL RLS restricts authenticated users to selecting only their own row.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} userId
 * @returns {Promise<{ authorized: boolean, error?: string }>}
 */
export async function checkIsAuthorizedAdmin(supabase, userId) {
  if (!userId) {
    return { authorized: false, error: 'Missing user ID.' };
  }

  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    return {
      authorized: false,
      error: `Authorization verification failed: ${error.message}`
    };
  }

  if (!data || data.user_id !== userId) {
    return {
      authorized: false,
      error: 'Access denied: Your account is not listed in public.admin_users.'
    };
  }

  return { authorized: true };
}

/**
 * Authenticates an administrator with email + password and verifies `admin_users` membership.
 * Immediately signs out if the user is not an authorized administrator.
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{ user: object, session: object }>}
 */
export async function loginAdmin(email, password) {
  const supabase = await getSupabaseClient();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password
  });

  if (error) {
    throw new Error(formatAuthError(error));
  }

  if (!data?.session || !data?.user) {
    throw new Error('Authentication succeeded without a valid session.');
  }

  const authz = await checkIsAuthorizedAdmin(supabase, data.user.id);
  if (!authz.authorized) {
    // Sign out immediately so unauthorized users do not hold an active session
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error(authz.error || 'Account is not authorized as an administrator.');
  }

  return {
    user: data.user,
    session: data.session
  };
}

/**
 * Checks whether an active, server-validated, and admin-authorized session exists.
 * Never throws; returns `{ authorized, user, session, reason }`.
 * @returns {Promise<{ authorized: boolean, user: object | null, session: object | null, reason?: string }>}
 */
export async function getAuthorizedAdminSession() {
  const supabase = await getSupabaseClient();

  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  if (sessionErr || !sessionData?.session) {
    return {
      authorized: false,
      user: null,
      session: null,
      reason: sessionErr ? formatAuthError(sessionErr) : 'no_session'
    };
  }

  // Validate token server-side with getUser() to catch expired or revoked tokens
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData?.user) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    return {
      authorized: false,
      user: null,
      session: null,
      reason: 'session_expired'
    };
  }

  const authz = await checkIsAuthorizedAdmin(supabase, userData.user.id);
  if (!authz.authorized) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    return {
      authorized: false,
      user: null,
      session: null,
      reason: 'not_admin'
    };
  }

  return {
    authorized: true,
    user: userData.user,
    session: sessionData.session
  };
}

/**
 * Protects dashboard routes. Redirects immediately to login if unauthenticated,
 * expired, or not authorized in `public.admin_users`.
 * @param {string} [loginUrl='./index.html']
 * @returns {Promise<{ supabase: object, user: object, session: object } | null>}
 */
export async function requireAdminAuth(loginUrl = './index.html') {
  const status = await getAuthorizedAdminSession();
  if (!status.authorized) {
    const reason = status.reason === 'no_session' ? 'login_required' : status.reason;
    const query = reason ? `?reason=${encodeURIComponent(reason)}` : '';
    window.location.replace(`${loginUrl}${query}`);
    return null;
  }

  const supabase = await getSupabaseClient();
  return {
    supabase,
    user: status.user,
    session: status.session
  };
}

/**
 * Subscribes to Supabase auth state changes (token expiry, sign-out, user update).
 * @param {(event: string, session: object | null) => void} callback
 * @returns {Promise<{ unsubscribe: () => void }>}
 */
export async function monitorAuthState(callback) {
  const supabase = await getSupabaseClient();
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return data.subscription;
}

/**
 * Signs out the active administrator session.
 */
export async function logoutAdmin() {
  try {
    const supabase = await getSupabaseClient();
    await supabase.auth.signOut();
  } catch {
    // Ignore errors during teardown if credentials are missing
  }
}
