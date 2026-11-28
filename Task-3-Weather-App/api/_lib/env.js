import fs from 'node:fs';
import path from 'node:path';

const PLACEHOLDER_KEYS = new Set([
  '',
  'your_openweathermap_api_key_here',
  'your_api_key_here',
  'replace_with_your_api_key',
  'changeme'
]);

/**
 * Strips surrounding matching quotes and unquoted trailing comments from an env value.
 * @param {string} raw
 * @returns {string}
 */
function cleanEnvValue(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const firstChar = trimmed[0];
  if (firstChar === '"' || firstChar === "'") {
    const endQuoteIdx = trimmed.indexOf(firstChar, 1);
    if (endQuoteIdx !== -1) {
      return trimmed.slice(1, endQuoteIdx);
    }
    return trimmed.slice(1);
  }

  const commentIdx = trimmed.search(/\s+#/);
  return (commentIdx === -1 ? trimmed : trimmed.slice(0, commentIdx)).trim();
}

/**
 * Loads environment variables from `.env` and `.env.local` in rootDir without
 * overwriting already-defined `process.env` entries.
 * @param {string} rootDir
 */
export function loadEnvFiles(rootDir = process.cwd()) {
  const candidates = ['.env', '.env.local'];
  for (const filename of candidates) {
    const filePath = path.join(rootDir, filename);
    if (!fs.existsSync(filePath)) continue;

    const content = fs.readFileSync(filePath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const normalized = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = normalized.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = normalized.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

      const value = cleanEnvValue(normalized.slice(eqIdx + 1));
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

/**
 * Checks whether an OpenWeatherMap API key is present and not a placeholder.
 * @param {string | undefined} key
 * @returns {boolean}
 */
export function isValidConfiguredKey(key) {
  if (typeof key !== 'string') return false;
  const normalized = key.trim();
  if (!normalized) return false;
  return !PLACEHOLDER_KEYS.has(normalized.toLowerCase());
}

/**
 * Resolves the configured OpenWeatherMap API key from process.env.
 * @param {string | undefined} overrideKey
 * @returns {string}
 */
export function getOpenWeatherApiKey(overrideKey) {
  const candidate = overrideKey ?? process.env.OPENWEATHER_API_KEY ?? '';
  const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
  return isValidConfiguredKey(trimmed) ? trimmed : '';
}
