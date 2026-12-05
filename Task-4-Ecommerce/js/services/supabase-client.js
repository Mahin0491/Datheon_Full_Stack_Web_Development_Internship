import { loadRuntimeConfig } from '../config.js';

const SUPABASE_ESM_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

const PLACEHOLDER_URL_FRAGMENTS = ['your-project-ref', 'YOUR_PROJECT_REF', 'example.supabase.co'];
const PLACEHOLDER_KEY_FRAGMENTS = [
  'your-supabase-publishable-or-anon-key',
  'YOUR_SUPABASE_PUBLISHABLE_KEY',
  'YOUR_ANON_KEY',
];

let cachedRuntime = null;

/**
 * Detect privileged service_role / sb_secret_ credentials that must NEVER appear in browser JS.
 */
export function isPrivilegedSecretKey(key) {
  if (typeof key !== 'string') {
    return false;
  }
  const trimmed = key.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith('sb_secret_')) {
    return true;
  }

  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const jsonStr =
        typeof atob === 'function'
          ? atob(padded)
          : Buffer.from(padded, 'base64').toString('utf8');
      const payload = JSON.parse(jsonStr);
      if (payload && (payload.role === 'service_role' || payload.role === 'supabase_admin')) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Validate public client configuration without trusting placeholders or secret keys.
 */
export function validatePublicSupabaseConfig(config) {
  const issues = [];
  if (!config || typeof config !== 'object') {
    return ['Supabase configuration object is missing.'];
  }

  const url = typeof config.supabaseUrl === 'string' ? config.supabaseUrl.trim() : '';
  const key =
    typeof config.supabasePublishableKey === 'string' ? config.supabasePublishableKey.trim() : '';

  if (!url || PLACEHOLDER_URL_FRAGMENTS.some((frag) => url.includes(frag))) {
    issues.push('Supabase Project URL is using a placeholder value.');
  } else {
    try {
      const parsed = new URL(url);
      if (
        parsed.protocol !== 'https:' &&
        parsed.hostname !== 'localhost' &&
        parsed.hostname !== '127.0.0.1'
      ) {
        issues.push('Supabase Project URL must use HTTPS (except localhost development).');
      }
    } catch {
      issues.push('Supabase Project URL is malformed.');
    }
  }

  if (!key || PLACEHOLDER_KEY_FRAGMENTS.some((frag) => key.includes(frag))) {
    issues.push('Supabase Publishable/Anon key is using a placeholder value.');
  } else if (isPrivilegedSecretKey(key)) {
    issues.push(
      'SECURITY BLOCKED: A privileged service_role or sb_secret_ key was found in client config.'
    );
  }

  return issues;
}

/**
 * Initialize or return cached Supabase client runtime state.
 * Falls back safely to `demo-fallback` mode when no Supabase project is configured.
 */
export async function getSupabaseRuntime({
  configOverride = null,
  createClientFn = null,
  forceReload = false,
} = {}) {
  if (cachedRuntime && !forceReload && !configOverride) {
    return cachedRuntime;
  }

  const config = configOverride || (await loadRuntimeConfig());
  const enabled = config?.features?.enableSupabase !== false;
  const issues = validatePublicSupabaseConfig(config);

  if (!enabled || issues.length > 0) {
    const fallbackState = Object.freeze({
      client: null,
      configured: false,
      mode: 'demo-fallback',
      issues: Object.freeze(enabled ? issues : ['Supabase integration disabled in config.']),
      config,
    });
    if (!configOverride) {
      cachedRuntime = fallbackState;
    }
    return fallbackState;
  }

  try {
    let factory = createClientFn;
    if (!factory) {
      const sdk = await import(SUPABASE_ESM_URL);
      factory = sdk.createClient;
    }

    const client = factory(config.supabaseUrl.trim(), config.supabasePublishableKey.trim(), {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });

    const liveState = Object.freeze({
      client,
      configured: true,
      mode: 'supabase',
      issues: Object.freeze([]),
      config,
    });
    if (!configOverride) {
      cachedRuntime = liveState;
    }
    return liveState;
  } catch (error) {
    const failedState = Object.freeze({
      client: null,
      configured: false,
      mode: 'demo-fallback',
      issues: Object.freeze([error?.message || 'Unable to load Supabase JS client.']),
      config,
    });
    if (!configOverride) {
      cachedRuntime = failedState;
    }
    return failedState;
  }
}

export function resetSupabaseRuntimeForTests() {
  cachedRuntime = null;
}

/**
 * Read active Supabase session user safely (returns null in demo fallback or signed-out state).
 */
export async function getCurrentAuthUser(client) {
  if (!client?.auth?.getSession) {
    return null;
  }
  try {
    const { data, error } = await client.auth.getSession();
    if (error) {
      return null;
    }
    return data?.session?.user ?? null;
  } catch {
    return null;
  }
}
