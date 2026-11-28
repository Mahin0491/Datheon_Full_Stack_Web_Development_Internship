/**
 * ============================================================================
 * CENTRALIZED SUPABASE CLIENT (Admin CMS)
 * ============================================================================
 * Credentials are read from: ../../js/supabase-config.js
 * Do NOT hardcode API secrets or service_role keys in this file.
 * ============================================================================
 */

import {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  STORAGE_BUCKETS,
  isSupabaseConfigured,
  getConfigIssues
} from '../../js/supabase-config.js';

const SDK_CDNS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
  'https://esm.sh/@supabase/supabase-js@2'
];

let clientPromise = null;

/**
 * Dynamically loads createClient from the official Supabase JS SDK v2 ESM CDN.
 * Falls back cleanly if the primary CDN cannot be reached.
 * @returns {Promise<Function>}
 */
async function loadCreateClient() {
  let lastError = null;
  for (const cdnUrl of SDK_CDNS) {
    try {
      const mod = await import(cdnUrl);
      if (mod && typeof mod.createClient === 'function') {
        return mod.createClient;
      }
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    `Unable to load the Supabase JavaScript SDK v2. Check your internet connection or CDN access.${lastError ? ` (${lastError.message})` : ''}`
  );
}

/**
 * Returns the singleton Supabase client instance for the Admin CMS.
 * Validates configuration before initializing the SDK.
 * @returns {Promise<import('@supabase/supabase-js').SupabaseClient>}
 */
export async function getSupabaseClient() {
  const issues = getConfigIssues();
  if (issues.length > 0) {
    throw new Error(issues.join(' '));
  }

  if (!clientPromise) {
    clientPromise = (async () => {
      const createClient = await loadCreateClient();
      return createClient(SUPABASE_URL.trim(), SUPABASE_PUBLISHABLE_KEY.trim(), {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: 'mahin-portfolio-cms-auth'
        }
      });
    })().catch(err => {
      clientPromise = null;
      throw err;
    });
  }

  return clientPromise;
}

/**
 * Validates that a string is a safe http(s) or mailto URL (blocks javascript:, data:, vbscript:).
 * @param {string} value
 * @param {{ allowMailto?: boolean }} [options]
 * @returns {boolean}
 */
export function isSafeUrl(value, { allowMailto = false } = {}) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return true;
    if (allowMailto && parsed.protocol === 'mailto:') return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Builds a safe public display URL for a stored path, external URL, or local asset.
 * @param {string} bucket
 * @param {string | null | undefined} pathOrUrl
 * @param {{ pathPrefix?: string }} [options]
 * @returns {string | null}
 */
export function resolveStorageUrl(bucket, pathOrUrl, { pathPrefix = '../' } = {}) {
  if (typeof pathOrUrl !== 'string') return null;
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return null;

  // Allow verified http(s) URLs directly
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return isSafeUrl(trimmed) ? trimmed : null;
  }

  // Reject dangerous URI schemes explicitly
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return null;
  }

  // Local workspace asset fallback (e.g. assets/profile-placeholder.svg)
  if (trimmed.startsWith('assets/') || trimmed.startsWith('./assets/')) {
    const normalizedLocal = trimmed.replace(/^\.\//, '');
    return `${pathPrefix}${normalizedLocal}`;
  }

  // Supabase Storage object path within bucket
  if (!isSupabaseConfigured()) return null;
  const cleanObjectPath = trimmed
    .replace(/^\/+/, '')
    .split('/')
    .filter(seg => seg && seg !== '.' && seg !== '..')
    .map(encodeURIComponent)
    .join('/');

  if (!cleanObjectPath) return null;
  const baseUrl = SUPABASE_URL.trim().replace(/\/+$/, '');
  return `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${cleanObjectPath}`;
}

export {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  STORAGE_BUCKETS,
  isSupabaseConfigured,
  getConfigIssues
};
