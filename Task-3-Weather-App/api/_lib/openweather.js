import { getOpenWeatherApiKey } from './env.js';

const DEFAULT_OWM_BASE_URL = 'https://api.openweathermap.org';
const ALLOWED_UNITS = new Set(['metric', 'imperial']);
const REQUEST_TIMEOUT_MS = 10000;

/**
 * Validates and normalizes shared weather/forecast query parameters.
 * Supports either `q` (city query) or `lat` + `lon` coordinates.
 * @param {Record<string, string | string[] | undefined>} query
 * @returns {{ ok: true, params: Record<string, string> } | { ok: false, status: number, code: string, message: string }}
 */
export function validateLocationQuery(query = {}) {
  const rawUnits = String(Array.isArray(query.units) ? query.units[0] : (query.units ?? 'metric')).trim().toLowerCase();
  const units = ALLOWED_UNITS.has(rawUnits) ? rawUnits : 'metric';

  const rawCity = Array.isArray(query.q) ? query.q[0] : query.q;
  const rawLat = Array.isArray(query.lat) ? query.lat[0] : query.lat;
  const rawLon = Array.isArray(query.lon) ? query.lon[0] : query.lon;

  if (rawLat !== undefined || rawLon !== undefined) {
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_COORDINATES',
        message: 'Coordinates must be valid latitude (-90 to 90) and longitude (-180 to 180) values.'
      };
    }
    return {
      ok: true,
      params: {
        lat: lat.toFixed(4),
        lon: lon.toFixed(4),
        units
      }
    };
  }

  const city = typeof rawCity === 'string' ? rawCity.trim() : '';
  if (!city) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_LOCATION',
      message: 'Please enter a city name or provide valid coordinates.'
    };
  }

  if (city.length > 120) {
    return {
      ok: false,
      status: 400,
      code: 'QUERY_TOO_LONG',
      message: 'City query is too long (maximum 120 characters).'
    };
  }

  return {
    ok: true,
    params: {
      q: city,
      units
    }
  };
}

/**
 * Validates geocode search query parameters.
 * @param {Record<string, string | string[] | undefined>} query
 */
export function validateGeocodeQuery(query = {}) {
  const rawCity = Array.isArray(query.q) ? query.q[0] : query.q;
  const city = typeof rawCity === 'string' ? rawCity.trim() : '';

  if (!city) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_LOCATION',
      message: 'Please provide a city name to search.'
    };
  }

  if (city.length > 120) {
    return {
      ok: false,
      status: 400,
      code: 'QUERY_TOO_LONG',
      message: 'City query is too long (maximum 120 characters).'
    };
  }

  const rawLimit = Number(Array.isArray(query.limit) ? query.limit[0] : (query.limit ?? 5));
  const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 5) : 5;

  return {
    ok: true,
    params: {
      q: city,
      limit: String(limit)
    }
  };
}

/**
 * Maps OpenWeatherMap error HTTP statuses into safe client-facing responses
 * without ever leaking upstream URLs or API keys.
 * @param {number} status
 * @returns {{ status: number, code: string, message: string }}
 */
function normalizeUpstreamError(status) {
  if (status === 400) {
    return {
      status: 400,
      code: 'INVALID_QUERY',
      message: 'Invalid location format. Try entering a city name like "Dhaka" or "London, GB".'
    };
  }
  if (status === 401) {
    return {
      status: 401,
      code: 'INVALID_API_KEY',
      message: 'OpenWeatherMap rejected the server API key. Check OPENWEATHER_API_KEY in .env and ensure it is activated.'
    };
  }
  if (status === 404) {
    return {
      status: 404,
      code: 'CITY_NOT_FOUND',
      message: 'City not found. Please check the spelling or add a country code (e.g., "Paris, FR").'
    };
  }
  if (status === 429) {
    return {
      status: 429,
      code: 'RATE_LIMITED',
      message: 'OpenWeatherMap rate limit reached. Please wait a moment and try again.'
    };
  }
  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    message: 'Unable to retrieve weather telemetry from OpenWeatherMap right now.'
  };
}

/**
 * Calls an OpenWeatherMap endpoint securely on the server side.
 * @param {object} options
 * @param {string} options.endpoint - Upstream pathname (e.g., '/data/2.5/weather')
 * @param {Record<string, string>} options.params - Validated query params
 * @param {string} [options.apiKey]
 * @param {string} [options.baseUrl]
 * @param {typeof fetch} [options.fetchImpl]
 */
export async function fetchOpenWeather({
  endpoint,
  params,
  apiKey,
  baseUrl = DEFAULT_OWM_BASE_URL,
  fetchImpl = fetch
}) {
  const resolvedKey = getOpenWeatherApiKey(apiKey);
  if (!resolvedKey) {
    return {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        error: 'API_KEY_MISSING',
        message: 'Server OpenWeatherMap API key is not configured. Copy .env.example to .env and set OPENWEATHER_API_KEY.'
      }
    };
  }

  const targetUrl = new URL(endpoint, baseUrl);
  for (const [k, v] of Object.entries(params)) {
    targetUrl.searchParams.set(k, v);
  }
  targetUrl.searchParams.set('appid', resolvedKey);

  try {
    const response = await fetchImpl(targetUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    if (!response.ok) {
      const mapped = normalizeUpstreamError(response.status);
      return {
        status: mapped.status,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          error: mapped.code,
          message: mapped.message
        }
      };
    }

    const data = await response.json();
    return {
      status: 200,
      headers: { 'Cache-Control': 'public, s-maxage=300, max-age=120' },
      body: data
    };
  } catch (error) {
    const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return {
      status: isTimeout ? 504 : 502,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        error: isTimeout ? 'UPSTREAM_TIMEOUT' : 'NETWORK_ERROR',
        message: isTimeout
          ? 'OpenWeatherMap took too long to respond. Please try again.'
          : 'Could not connect to OpenWeatherMap API. Check your internet connection and try again.'
      }
    };
  }
}

/**
 * Extracts query parameters safely from Vercel or raw Node IncomingMessage requests.
 * @param {import('node:http').IncomingMessage & { query?: Record<string, string | string[]> }} req
 * @returns {Record<string, string | string[] | undefined>}
 */
export function getRequestQuery(req) {
  if (req?.query && typeof req.query === 'object') {
    return req.query;
  }
  const url = new URL(req?.url || '/', 'http://localhost');
  const query = {};
  for (const [key, value] of url.searchParams.entries()) {
    query[key] = value;
  }
  return query;
}

/**
 * Generic Vercel/Node serverless handler helper for GET JSON responses.
 */
export function sendJson(res, status, payload, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.end(JSON.stringify(payload));
}
