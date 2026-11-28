/**
 * ============================================================================
 * SUPABASE FRONTEND CONFIGURATION
 * ============================================================================
 * Insert your Supabase Project URL and Publishable (anon) Key below.
 *
 * How to find these credentials:
 * 1. Open your Supabase Dashboard -> Project Settings (gear icon) -> API.
 * 2. Copy "Project URL" (e.g. https://abcdefghijklmno.supabase.co).
 * 3. Copy "Publishable key" (sb_publishable_...) or legacy "anon public" key.
 *
 * SECURITY WARNING:
 * - ONLY use the public Publishable / anon key here.
 * - NEVER paste your service_role key, sb_secret_ key, or database password
 *   into any frontend file. Security is enforced by PostgreSQL RLS policies.
 * ============================================================================
 */

export const SUPABASE_URL = 'https://bxtjobqisdrekvdxbctu.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_DmFh9MT3A5mVDv2UlyIvBQ_X38PopCS';

export const STORAGE_BUCKETS = Object.freeze({
  MEDIA: 'portfolio-media',
  RESUME: 'portfolio-resume'
});

const PLACEHOLDER_URL_PATTERNS = [
  'YOUR_PROJECT_REF',
  '<your-project-ref>',
  'example.supabase.co'
];

const PLACEHOLDER_KEY_PATTERNS = [
  'YOUR_SUPABASE_PUBLISHABLE_KEY',
  '<your-publishable-key>',
  'YOUR_ANON_KEY'
];

/**
 * Detects if someone accidentally placed a privileged secret/service_role key
 * into frontend configuration.
 * @param {string} key
 * @returns {boolean}
 */
export function isPrivilegedSecretKey(key) {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed) return false;

  if (trimmed.startsWith('sb_secret_')) {
    return true;
  }

  // Inspect legacy JWT payload role claim without trusting or verifying signature
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
      const payload = JSON.parse(atob(padded));
      if (payload && (payload.role === 'service_role' || payload.role === 'supabase_admin')) {
        return true;
      }
    } catch {
      // Non-JWT token format or malformed base64; ignore
    }
  }
  return false;
}

/**
 * Returns a list of human-readable configuration issues, or [] when valid.
 * @returns {string[]}
 */
export function getConfigIssues() {
  const issues = [];
  const url = typeof SUPABASE_URL === 'string' ? SUPABASE_URL.trim() : '';
  const key = typeof SUPABASE_PUBLISHABLE_KEY === 'string' ? SUPABASE_PUBLISHABLE_KEY.trim() : '';

  const isPlaceholderUrl = !url || PLACEHOLDER_URL_PATTERNS.some(pattern => url.includes(pattern));
  if (isPlaceholderUrl) {
    issues.push('Supabase Project URL is still set to the placeholder in js/supabase-config.js.');
  } else {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
        issues.push('Supabase Project URL must use https://bxtjobqisdrekvdxbctu.supabase.co');
      }
    } catch {
      issues.push('Supabase Project URL is not a valid URL.');
    }
  }

  const isPlaceholderKey = !key || PLACEHOLDER_KEY_PATTERNS.some(pattern => key.includes(pattern));
  if (isPlaceholderKey) {
    issues.push('Supabase Publishable Key is still set to the placeholder in js/supabase-config.js.');
  } else if (isPrivilegedSecretKey(key)) {
    issues.push('SECURITY BLOCKED: A secret/service_role key was detected in js/supabase-config.js. Replace it immediately with your public Publishable (anon) key.');
  }

  return issues;
}

/**
 * Returns true when valid, non-placeholder, non-secret Supabase config exists.
 * @returns {boolean}
 */
export function isSupabaseConfigured() {
  return getConfigIssues().length === 0;
}
