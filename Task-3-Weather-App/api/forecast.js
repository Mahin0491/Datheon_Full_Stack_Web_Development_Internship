import { fetchOpenWeather, getRequestQuery, sendJson, validateLocationQuery } from './_lib/openweather.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' }, { Allow: 'GET' });
  }

  const validation = validateLocationQuery(getRequestQuery(req));
  if (!validation.ok) {
    return sendJson(
      res,
      validation.status,
      { error: validation.code, message: validation.message },
      { 'Cache-Control': 'no-store' }
    );
  }

  const result = await fetchOpenWeather({
    endpoint: '/data/2.5/forecast',
    params: validation.params
  });

  return sendJson(res, result.status, result.body, result.headers);
}
