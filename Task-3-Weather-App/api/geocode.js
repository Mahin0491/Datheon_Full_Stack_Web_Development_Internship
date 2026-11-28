import { fetchOpenWeather, getRequestQuery, sendJson, validateGeocodeQuery } from './_lib/openweather.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' }, { Allow: 'GET' });
  }

  const validation = validateGeocodeQuery(getRequestQuery(req));
  if (!validation.ok) {
    return sendJson(
      res,
      validation.status,
      { error: validation.code, message: validation.message },
      { 'Cache-Control': 'no-store' }
    );
  }

  const result = await fetchOpenWeather({
    endpoint: '/geo/1.0/direct',
    params: validation.params
  });

  return sendJson(res, result.status, result.body, result.headers);
}
