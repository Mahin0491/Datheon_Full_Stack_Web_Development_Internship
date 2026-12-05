import { AROMABYTE_CONFIG as EXAMPLE_CONFIG } from './config.example.js';

const LOCAL_CONFIG_FLAG_KEY = 'aromabyte_use_local_config';

/**
 * Resolve browser runtime configuration safely without generating 404 console errors
 * when the gitignored `js/config.local.js` file has not been created yet.
 */
export async function loadRuntimeConfig() {
  if (globalThis.__AROMABYTE_CONFIG__ && typeof globalThis.__AROMABYTE_CONFIG__ === 'object') {
    return globalThis.__AROMABYTE_CONFIG__;
  }

  let shouldLoadLocal = false;
  try {
    const params = new URLSearchParams(globalThis.location?.search || '');
    if (params.get('local_config') === '1') {
      globalThis.localStorage?.setItem(LOCAL_CONFIG_FLAG_KEY, 'true');
      shouldLoadLocal = true;
    } else if (params.get('local_config') === '0') {
      globalThis.localStorage?.removeItem(LOCAL_CONFIG_FLAG_KEY);
    } else {
      shouldLoadLocal = globalThis.localStorage?.getItem(LOCAL_CONFIG_FLAG_KEY) === 'true';
    }
  } catch {
    shouldLoadLocal = false;
  }

  if (shouldLoadLocal) {
    try {
      const localModule = await import('./config.local.js');
      if (localModule?.AROMABYTE_CONFIG) {
        return localModule.AROMABYTE_CONFIG;
      }
    } catch {
      // Clear stale flag if local file was removed
      try {
        globalThis.localStorage?.removeItem(LOCAL_CONFIG_FLAG_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }

  return EXAMPLE_CONFIG;
}
