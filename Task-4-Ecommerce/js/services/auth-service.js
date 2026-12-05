import { parseValidUuid } from '../utils.js';
import { getSupabaseRuntime } from './supabase-client.js';

export const OTP_LENGTH = 6;
export const MIN_OTP_LENGTH = 6;
export const MAX_OTP_LENGTH = 8;
export const RESEND_COOLDOWN_SECONDS = 60;
export const MIN_PASSWORD_LENGTH = 8;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOCAL_CONFIG_FLAG_KEY = 'aromabyte_use_local_config';

function isLoopbackOrigin(origin) {
  return typeof origin === 'string' && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin);
}

function sanitizeSafeErrorText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/sb_(publishable|secret)_[A-Za-z0-9._-]+/g, '[redacted]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted]')
    .trim()
    .slice(0, 220);
}

/**
 * Validate and sanitize internal redirect paths to prevent open-redirect attacks.
 * Only relative same-origin destinations are allowed.
 */
export function sanitizeRedirectTarget(rawTarget, fallback = './index.html') {
  if (typeof rawTarget !== 'string') {
    return fallback;
  }
  const trimmed = rawTarget.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return fallback;
    }
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, 'https://aromabyte.local');
    if (parsed.origin !== 'https://aromabyte.local') {
      return fallback;
    }
    const cleanPath = parsed.pathname.replace(/^\/+/, '');
    if (!cleanPath) {
      return fallback;
    }
    return `./${cleanPath}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

function extractHashCallbackParams(rawHash) {
  const cleaned = String(rawHash || '').replace(/^#+/, '').trim();
  if (!cleaned || !cleaned.includes('=')) {
    return new URLSearchParams();
  }
  const normalized = cleaned.replace(/^[a-z0-9_-]+(?=[&#?])/i, '').replace(/^[&#?]+/, '');
  return new URLSearchParams(normalized);
}

/**
 * Parse auth callback state from query params and URL fragment without trusting
 * URL parameters as verification proof or exposing raw tokens in UI state.
 */
export function parseAuthCallbackParams(locationObj = globalThis.location) {
  const searchStr = typeof locationObj?.search === 'string' ? locationObj.search : '';
  const hashStr = typeof locationObj?.hash === 'string' ? locationObj.hash : '';
  const searchParams = new URLSearchParams(searchStr);
  const hashParams = extractHashCallbackParams(hashStr);

  const code = String(searchParams.get('code') || hashParams.get('code') || '').trim();
  const hasCode = Boolean(code);
  const hasTokenParams = Boolean(
    hashParams.get('access_token') ||
      hashParams.get('refresh_token') ||
      searchParams.get('token_hash') ||
      hashParams.get('token_hash')
  );
  const type = String(searchParams.get('type') || hashParams.get('type') || '')
    .trim()
    .toLowerCase();
  const error = sanitizeSafeErrorText(searchParams.get('error') || hashParams.get('error') || '');
  const errorCode = sanitizeSafeErrorText(
    searchParams.get('error_code') || hashParams.get('error_code') || ''
  ).toLowerCase();
  const errorDescription = sanitizeSafeErrorText(
    searchParams.get('error_description') || hashParams.get('error_description') || ''
  );

  const lowerHash = hashStr.toLowerCase();
  let viewHint = '';
  if (lowerHash.includes('reset-password') || type === 'recovery') {
    viewHint = 'reset-password';
  } else if (lowerHash.includes('verify-otp')) {
    viewHint = 'verify-otp';
  } else if (lowerHash.includes('forgot-password')) {
    viewHint = 'forgot-password';
  } else if (lowerHash.includes('register')) {
    viewHint = 'register';
  }

  return {
    isCallback: hasCode || hasTokenParams || Boolean(error || errorCode || errorDescription),
    hasCode,
    code,
    hasTokenParams,
    type,
    error,
    errorCode,
    errorDescription,
    viewHint,
  };
}

/**
 * Build a safe same-origin auth.html redirect URL for Supabase email callbacks.
 * Preserves `?local_config=1` when explicitly active in local development.
 */
export function buildAuthCallbackUrl(hashFragment = '#login', locationObj = globalThis.location) {
  const safeHash = typeof hashFragment === 'string' && hashFragment.startsWith('#')
    ? hashFragment
    : '#login';

  if (locationObj && typeof locationObj.origin === 'string' && locationObj.origin !== 'null') {
    const baseDir = String(locationObj.pathname || '/').replace(/[^/]*$/, '');
    const params = new URLSearchParams(typeof locationObj.search === 'string' ? locationObj.search : '');
    const explicitLocal = params.get('local_config');
    let useLocalConfig = explicitLocal === '1';

    if (!useLocalConfig && explicitLocal !== '0' && isLoopbackOrigin(locationObj.origin)) {
      try {
        useLocalConfig = globalThis.localStorage?.getItem?.(LOCAL_CONFIG_FLAG_KEY) === 'true';
      } catch {
        useLocalConfig = false;
      }
    }

    const query = useLocalConfig ? '?local_config=1' : '';
    return `${locationObj.origin}${baseDir}auth.html${query}${safeHash}`;
  }
  return `./auth.html${safeHash}`;
}

export function validateFullName(fullName) {
  const clean = typeof fullName === 'string' ? fullName.trim().replace(/\s+/g, ' ') : '';
  if (clean.length < 2) {
    return { valid: false, value: '', error: 'Full name must be at least 2 characters.' };
  }
  if (clean.length > 120) {
    return { valid: false, value: '', error: 'Full name must be 120 characters or fewer.' };
  }
  return { valid: true, value: clean, error: '' };
}

export function validateEmail(email) {
  const clean = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!clean || clean.length > 254 || !EMAIL_REGEX.test(clean)) {
    return { valid: false, value: '', error: 'Please enter a valid email address.' };
  }
  return { valid: true, value: clean, error: '' };
}

export function evaluatePasswordStrength(password) {
  const value = typeof password === 'string' ? password : '';
  const checks = {
    minLength: value.length >= MIN_PASSWORD_LENGTH,
    hasLetter: /[a-zA-Z]/.test(value),
    hasDigit: /\d/.test(value),
    hasMixedOrSymbol: /([A-Z].*[a-z]|[a-z].*[A-Z]|[^a-zA-Z0-9])/.test(value),
  };

  let score = 0;
  if (checks.minLength) score += 1;
  if (checks.hasLetter) score += 1;
  if (checks.hasDigit) score += 1;
  if (checks.hasMixedOrSymbol && value.length >= 10) score += 1;

  const valid = checks.minLength && checks.hasLetter && checks.hasDigit;
  const labels = ['Weak', 'Weak', 'Fair', 'Good', 'Strong'];

  let error = '';
  if (!checks.minLength) {
    error = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  } else if (!checks.hasLetter || !checks.hasDigit) {
    error = 'Password must include both letters and at least one number.';
  }

  return {
    valid,
    score,
    label: labels[score] || 'Weak',
    checks,
    error,
  };
}

export function validateOtpToken(token, lengthOrOptions = {}) {
  let minLength = MIN_OTP_LENGTH;
  let maxLength = MAX_OTP_LENGTH;

  if (typeof lengthOrOptions === 'number' && Number.isInteger(lengthOrOptions) && lengthOrOptions > 0) {
    minLength = lengthOrOptions;
    maxLength = lengthOrOptions;
  } else if (lengthOrOptions && typeof lengthOrOptions === 'object') {
    if (Number.isInteger(lengthOrOptions.minLength) && lengthOrOptions.minLength > 0) {
      minLength = lengthOrOptions.minLength;
    }
    if (Number.isInteger(lengthOrOptions.maxLength) && lengthOrOptions.maxLength >= minLength) {
      maxLength = lengthOrOptions.maxLength;
    }
  }

  const clean = typeof token === 'string' ? token.replace(/\s+/g, '') : '';
  const pattern = new RegExp(`^\\d{${minLength},${maxLength}}$`);
  if (!pattern.test(clean)) {
    const lengthLabel = minLength === maxLength ? `${minLength}` : `${minLength} to ${maxLength}`;
    return {
      valid: false,
      value: '',
      error: `Please enter the ${lengthLabel}-digit verification code sent to your email.`,
    };
  }
  return { valid: true, value: clean, error: '' };
}

export function formatAuthError(error, fallback = 'Authentication request failed.') {
  const rawMessage = sanitizeSafeErrorText(error?.message || error?.error_description || '');
  const lower = `${rawMessage} ${error?.code || error?.error_code || ''}`.toLowerCase();

  if (!rawMessage && !error?.code && !error?.error_code) {
    return { message: fallback, code: 'AUTH_ERROR' };
  }
  if (lower.includes('invalid login credentials') || lower.includes('invalid credentials')) {
    return {
      message: 'Invalid email or password. Please check your credentials and try again.',
      code: 'INVALID_CREDENTIALS',
    };
  }
  if (lower.includes('email not confirmed')) {
    return {
      message: 'Please verify your email address with the verification link or OTP code before signing in.',
      code: 'EMAIL_NOT_CONFIRMED',
    };
  }
  if (
    lower.includes('expired') ||
    lower.includes('token has expired') ||
    lower.includes('otp_expired')
  ) {
    return {
      message: 'This verification code or link has expired. Please request a new one.',
      code: 'TOKEN_EXPIRED',
    };
  }
  if (
    lower.includes('code verifier') ||
    lower.includes('flow_state') ||
    lower.includes('flow state') ||
    lower.includes('pkce') ||
    lower.includes('invalid_grant')
  ) {
    return {
      message:
        'This verification or recovery link could not be verified in this browser session or has already been used. Please request a new one or enter your verification code.',
      code: 'CALLBACK_SESSION_MISMATCH',
    };
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      message: 'Too many attempts. Please wait a moment before trying again.',
      code: 'RATE_LIMITED',
    };
  }
  if (lower.includes('already registered') || lower.includes('user already exists')) {
    return {
      message: 'Unable to complete registration with that email. Try signing in or resetting your password.',
      code: 'USER_EXISTS',
    };
  }
  if (lower.includes('same password') || lower.includes('different from the old password')) {
    return {
      message: 'New password must be different from your previous password.',
      code: 'SAME_PASSWORD',
    };
  }
  if (lower.includes('access_denied')) {
    return {
      message: rawMessage || 'Verification request was rejected or cancelled. Please request a new email.',
      code: 'ACCESS_DENIED',
    };
  }
  return {
    message: rawMessage || fallback,
    code: error?.code || error?.error_code || 'AUTH_ERROR',
  };
}

async function resolveClient(clientOverride = null) {
  if (clientOverride) {
    return { client: clientOverride, configured: true };
  }
  const runtime = await getSupabaseRuntime();
  return {
    client: runtime.client,
    configured: runtime.configured,
    issues: runtime.issues,
  };
}

function unconfiguredResponse() {
  return {
    ok: false,
    configured: false,
    code: 'SUPABASE_UNCONFIGURED',
    error:
      'Live authentication requires a connected Supabase project in js/config.local.js. Demo catalog preview cannot create accounts.',
  };
}

/**
 * Safely synchronize customer profile from PostgreSQL `profiles`.
 * Never sets or modifies `role` or `is_active` from client inputs.
 */
export async function syncCustomerProfile({
  user,
  fullNameFallback = '',
  client: clientOverride = null,
} = {}) {
  const userId = parseValidUuid(user?.id);
  if (!userId) {
    return { ok: false, profile: null, error: 'Valid authenticated user is required.' };
  }

  const { client } = await resolveClient(clientOverride);
  if (!client) {
    return { ok: false, profile: null, error: 'Supabase client unavailable.' };
  }

  try {
    const { data: existing, error: fetchError } = await client
      .from('profiles')
      .select('id, email, full_name, phone, role, is_active, created_at')
      .eq('id', userId)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, profile: null, error: fetchError.message || 'Unable to load profile.' };
    }

    if (!existing) {
      return {
        ok: false,
        profile: null,
        error: 'Customer profile record has not been initialized by the database trigger.',
      };
    }

    // Backfill non-privileged full_name only if currently blank and valid input exists
    const candidateName =
      fullNameFallback || user?.user_metadata?.full_name || '';
    const nameCheck = validateFullName(candidateName);

    if (!existing.full_name && nameCheck.valid) {
      const { data: updated, error: updateError } = await client
        .from('profiles')
        .update({ full_name: nameCheck.value })
        .eq('id', userId)
        .select('id, email, full_name, phone, role, is_active, created_at')
        .maybeSingle();

      if (!updateError && updated) {
        return { ok: true, profile: Object.freeze(updated), error: '' };
      }
    }

    return { ok: true, profile: Object.freeze(existing), error: '' };
  } catch (error) {
    return {
      ok: false,
      profile: null,
      error: error?.message || 'Unexpected error while synchronizing profile.',
    };
  }
}

/**
 * Register a new customer account via Supabase Auth email OTP confirmation.
 * Hardcodes customer-only metadata (never passes role).
 */
export async function registerCustomer({
  fullName,
  email,
  password,
  confirmPassword,
  emailRedirectTo,
  client: clientOverride = null,
} = {}) {
  const nameCheck = validateFullName(fullName);
  if (!nameCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: nameCheck.error };
  }

  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: emailCheck.error };
  }

  const passCheck = evaluatePasswordStrength(password);
  if (!passCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: passCheck.error };
  }

  if (password !== confirmPassword) {
    return {
      ok: false,
      configured: true,
      code: 'VALIDATION_ERROR',
      error: 'Password and confirmation password do not match.',
    };
  }

  const { client, configured } = await resolveClient(clientOverride);
  if (!configured || !client) {
    return unconfiguredResponse();
  }

  try {
    const safeRedirect = emailRedirectTo || buildAuthCallbackUrl('#verify-otp');
    const { data, error } = await client.auth.signUp({
      email: emailCheck.value,
      password,
      options: {
        // Only pass safe display name; role is strictly assigned in PostgreSQL trigger (`'customer'`)
        data: { full_name: nameCheck.value },
        emailRedirectTo: safeRedirect,
      },
    });

    if (error) {
      const formatted = formatAuthError(error, 'Unable to create account.');
      return { ok: false, configured: true, code: formatted.code, error: formatted.message };
    }

    // Supabase returns empty identities array when email already exists and obfuscation is on
    if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
      return {
        ok: false,
        configured: true,
        code: 'USER_EXISTS',
        error:
          'Unable to register with that email address. If you already have an account, please sign in or recover your password.',
      };
    }

    return {
      ok: true,
      configured: true,
      email: emailCheck.value,
      fullName: nameCheck.value,
      needsOtpVerification: !data?.session,
      session: data?.session ?? null,
      user: data?.user ?? null,
    };
  } catch (error) {
    const formatted = formatAuthError(error, 'Network error during registration.');
    return { ok: false, configured: true, code: formatted.code, error: formatted.message };
  }
}

/**
 * Verify signup email OTP (`type: 'signup'`) and synchronize customer profile.
 */
export async function verifyCustomerOtp({
  email,
  token,
  client: clientOverride = null,
} = {}) {
  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: emailCheck.error };
  }

  const otpCheck = validateOtpToken(token);
  if (!otpCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: otpCheck.error };
  }

  const { client, configured } = await resolveClient(clientOverride);
  if (!configured || !client) {
    return unconfiguredResponse();
  }

  try {
    const { data, error } = await client.auth.verifyOtp({
      email: emailCheck.value,
      token: otpCheck.value,
      type: 'signup',
    });

    if (error) {
      const formatted = formatAuthError(error, 'Invalid or expired verification code.');
      return { ok: false, configured: true, code: formatted.code, error: formatted.message };
    }

    const session = data?.session ?? null;
    const user = data?.user ?? session?.user ?? null;

    if (!session || !user) {
      return {
        ok: false,
        configured: true,
        code: 'SESSION_MISSING',
        error: 'Verification did not return an active session. Please try signing in.',
      };
    }

    const profileRes = await syncCustomerProfile({ user, client });
    return {
      ok: true,
      configured: true,
      session,
      user,
      profile: profileRes.profile,
      profileError: profileRes.error,
    };
  } catch (error) {
    const formatted = formatAuthError(error, 'Network error while verifying code.');
    return { ok: false, configured: true, code: formatted.code, error: formatted.message };
  }
}

/**
 * Resend signup verification OTP code (`type: 'signup'`).
 */
export async function resendCustomerOtp({ email, client: clientOverride = null } = {}) {
  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: emailCheck.error };
  }

  const { client, configured } = await resolveClient(clientOverride);
  if (!configured || !client) {
    return unconfiguredResponse();
  }

  try {
    const { error } = await client.auth.resend({
      type: 'signup',
      email: emailCheck.value,
    });

    if (error) {
      const formatted = formatAuthError(error, 'Unable to resend verification code.');
      return { ok: false, configured: true, code: formatted.code, error: formatted.message };
    }

    return {
      ok: true,
      configured: true,
      email: emailCheck.value,
    };
  } catch (error) {
    const formatted = formatAuthError(error, 'Network error while resending verification code.');
    return { ok: false, configured: true, code: formatted.code, error: formatted.message };
  }
}

/**
 * Sign in customer using email and password.
 */
export async function loginCustomer({ email, password, client: clientOverride = null } = {}) {
  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: emailCheck.error };
  }

  if (typeof password !== 'string' || password.length === 0) {
    return {
      ok: false,
      configured: true,
      code: 'VALIDATION_ERROR',
      error: 'Please enter your password.',
    };
  }

  const { client, configured } = await resolveClient(clientOverride);
  if (!configured || !client) {
    return unconfiguredResponse();
  }

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: emailCheck.value,
      password,
    });

    if (error) {
      const formatted = formatAuthError(error, 'Unable to sign in.');
      return {
        ok: false,
        configured: true,
        code: formatted.code,
        error: formatted.message,
        email: emailCheck.value,
      };
    }

    const session = data?.session ?? null;
    const user = data?.user ?? session?.user ?? null;
    if (!session || !user) {
      return {
        ok: false,
        configured: true,
        code: 'INVALID_CREDENTIALS',
        error: 'Unable to establish an authenticated session.',
      };
    }

    const profileRes = await syncCustomerProfile({ user, client });
    if (profileRes.profile && profileRes.profile.is_active === false) {
      await client.auth.signOut().catch(() => {});
      return {
        ok: false,
        configured: true,
        code: 'ACCOUNT_DISABLED',
        error: 'This account is currently inactive. Please contact AromaByte support.',
      };
    }

    return {
      ok: true,
      configured: true,
      session,
      user,
      profile: profileRes.profile,
    };
  } catch (error) {
    const formatted = formatAuthError(error, 'Network error while signing in.');
    return { ok: false, configured: true, code: formatted.code, error: formatted.message };
  }
}

/**
 * Sign out active customer session cleanly via Supabase Auth.
 */
export async function logoutCustomer({ client: clientOverride = null } = {}) {
  const { client, configured } = await resolveClient(clientOverride);
  if (!configured || !client) {
    return { ok: true, configured: false };
  }

  try {
    const { error } = await client.auth.signOut();
    if (error) {
      const formatted = formatAuthError(error, 'Unable to sign out.');
      return { ok: false, configured: true, error: formatted.message };
    }
    return { ok: true, configured: true };
  } catch (error) {
    const formatted = formatAuthError(error, 'Network error while signing out.');
    return { ok: false, configured: true, error: formatted.message };
  }
}

/**
 * Request a Supabase password recovery email with privacy-conscious confirmation.
 */
export async function requestCustomerPasswordReset({
  email,
  redirectTo,
  client: clientOverride = null,
} = {}) {
  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: emailCheck.error };
  }

  const { client, configured } = await resolveClient(clientOverride);
  if (!configured || !client) {
    return unconfiguredResponse();
  }

  try {
    const safeRedirect = redirectTo || buildAuthCallbackUrl('#reset-password');
    const { error } = await client.auth.resetPasswordForEmail(emailCheck.value, {
      redirectTo: safeRedirect,
    });

    if (error) {
      const formatted = formatAuthError(error, 'Unable to initiate password recovery.');
      if (formatted.code === 'RATE_LIMITED') {
        return { ok: false, configured: true, code: formatted.code, error: formatted.message };
      }
      // Avoid enumerating whether an email exists on generic lookup errors
    }

    return {
      ok: true,
      configured: true,
      message:
        'If an account is registered with that email address, a password recovery link has been sent.',
    };
  } catch (error) {
    const formatted = formatAuthError(error, 'Network error while requesting password recovery.');
    return { ok: false, configured: true, code: formatted.code, error: formatted.message };
  }
}

/**
 * Complete password reset inside an active Supabase recovery session (`updateUser`).
 */
export async function updateCustomerPassword({
  newPassword,
  confirmPassword,
  client: clientOverride = null,
} = {}) {
  const passCheck = evaluatePasswordStrength(newPassword);
  if (!passCheck.valid) {
    return { ok: false, configured: true, code: 'VALIDATION_ERROR', error: passCheck.error };
  }

  if (newPassword !== confirmPassword) {
    return {
      ok: false,
      configured: true,
      code: 'VALIDATION_ERROR',
      error: 'New password and confirmation do not match.',
    };
  }

  const { client, configured } = await resolveClient(clientOverride);
  if (!configured || !client) {
    return unconfiguredResponse();
  }

  try {
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError || !sessionData?.session) {
      return {
        ok: false,
        configured: true,
        code: 'RECOVERY_SESSION_INVALID',
        error:
          'Your password recovery session is missing or expired. Please request a new recovery email.',
      };
    }

    const { data, error } = await client.auth.updateUser({ password: newPassword });
    if (error) {
      const formatted = formatAuthError(error, 'Unable to update password.');
      return { ok: false, configured: true, code: formatted.code, error: formatted.message };
    }

    return {
      ok: true,
      configured: true,
      user: data?.user ?? sessionData.session.user,
      message: 'Your password has been updated. You may continue signed in or return to sign in.',
    };
  } catch (error) {
    const formatted = formatAuthError(error, 'Network error while updating password.');
    return { ok: false, configured: true, code: formatted.code, error: formatted.message };
  }
}
