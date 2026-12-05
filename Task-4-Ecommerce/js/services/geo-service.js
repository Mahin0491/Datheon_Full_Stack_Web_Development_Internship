import { normalizeCurrency } from './currency-service.js';

export const CURRENCY_PREF_STORAGE_KEY = 'aromabyte_currency_pref_v1';
const GEO_TIMEOUT_MS = 2500;

function readSavedPreference(storage) {
  if (!storage) {
    return null;
  }
  try {
    const val = storage.getItem(CURRENCY_PREF_STORAGE_KEY);
    if (val === 'BDT' || val === 'USD') {
      return val;
    }
  } catch {
    return null;
  }
  return null;
}

export function saveManualCurrencyPreference(currency, storage = globalThis.localStorage) {
  const normalized = normalizeCurrency(currency);
  try {
    storage?.setItem(CURRENCY_PREF_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage restriction errors
  }
  return normalized;
}

export function clearManualCurrencyPreference(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(CURRENCY_PREF_STORAGE_KEY);
  } catch {
    // Ignore storage restriction errors
  }
}

export function mapCountryToDefaultCurrency(countryCode) {
  const upper = typeof countryCode === 'string' ? countryCode.trim().toUpperCase() : '';
  return upper === 'BD' ? 'BDT' : 'USD';
}

function detectLocaleFallback({ timeZone, language } = {}) {
  let tz = timeZone;
  if (!tz) {
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      tz = '';
    }
  }
  const lang = String(language ?? globalThis.navigator?.language ?? '').toLowerCase();

  if (tz === 'Asia/Dhaka' || lang === 'bn-bd' || lang.endsWith('-bd')) {
    return {
      countryCode: 'BD',
      defaultCurrency: 'BDT',
      source: 'locale_fallback',
      trusted: false,
    };
  }

  return {
    countryCode: 'INTL',
    defaultCurrency: 'USD',
    source: 'locale_fallback',
    trusted: false,
  };
}

/**
 * Resolve visitor country & currency using an optional trusted Edge geo endpoint,
 * falling back safely to locale detection while honoring explicit manual selection.
 * NOTE: Never treated as authoritative at checkout; server reads verified address row.
 */
export async function detectVisitorContext({
  geoEndpoint = null,
  fetchImpl = globalThis.fetch,
  storage = globalThis.localStorage,
  timeZone,
  language,
} = {}) {
  const manualCurrency = readSavedPreference(storage);

  let detected = null;
  if (typeof geoEndpoint === 'string' && geoEndpoint.trim() && typeof fetchImpl === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GEO_TIMEOUT_MS);
    try {
      const response = await fetchImpl(geoEndpoint.trim(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (response.ok) {
        const data = await response.json();
        const code = typeof data?.countryCode === 'string' ? data.countryCode.trim().toUpperCase() : '';
        if (/^[A-Z]{2}$/.test(code)) {
          detected = {
            countryCode: code,
            defaultCurrency: mapCountryToDefaultCurrency(code),
            source: 'trusted_geo_endpoint',
            trusted: true,
          };
        }
      }
    } catch {
      // Safe silent fallback to non-authoritative locale hints
    } finally {
      clearTimeout(timer);
    }
  }

  if (!detected) {
    detected = detectLocaleFallback({ timeZone, language });
  }

  return {
    countryCode: detected.countryCode,
    defaultCurrency: detected.defaultCurrency,
    currency: manualCurrency || detected.defaultCurrency,
    manualOverride: Boolean(manualCurrency),
    source: detected.source,
    trusted: detected.trusted,
  };
}
