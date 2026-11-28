import { getOpenWeatherApiKey } from './_lib/env.js';
import { sendJson } from './_lib/openweather.js';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' }, { Allow: 'GET' });
  }

  const configured = Boolean(getOpenWeatherApiKey());
  return sendJson(
    res,
    200,
    {
      ok: true,
      configured,
      provider: 'OpenWeatherMap',
      mode: 'proxy'
    },
    { 'Cache-Control': 'no-store' }
  );
}
