import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getOpenWeatherApiKey, isValidConfiguredKey, loadEnvFiles } from '../api/_lib/env.js';
import forecastHandler from '../api/forecast.js';
import geocodeHandler from '../api/geocode.js';
import healthHandler from '../api/health.js';
import weatherHandler from '../api/weather.js';
import { createAppServer } from '../local-server.js';

function listenServer(server) {
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
    server.on('error', reject);
  });
}

function rawGetStatus(baseUrl, rawPath) {
  return new Promise((resolve, reject) => {
    const target = new URL(baseUrl);
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: rawPath,
        method: 'GET'
      },
      res => {
        res.resume();
        resolve(res.statusCode);
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function closeServer(server) {
  return new Promise(resolve => server.close(resolve));
}

test('env helpers parse .env files safely and reject placeholders', () => {
  assert.equal(isValidConfiguredKey('your_openweathermap_api_key_here'), false);
  assert.equal(isValidConfiguredKey(''), false);
  assert.equal(isValidConfiguredKey('abc123validkey'), true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'owm-env-test-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      '# comment\nTEST_OWM_KEY="secret-value-123" # inline comment\nTEST_PORT=4100\n',
      'utf8'
    );
    delete process.env.TEST_OWM_KEY;
    delete process.env.TEST_PORT;

    loadEnvFiles(tmpDir);
    assert.equal(process.env.TEST_OWM_KEY, 'secret-value-123');
    assert.equal(process.env.TEST_PORT, '4100');
    assert.equal(getOpenWeatherApiKey(process.env.TEST_OWM_KEY), 'secret-value-123');
  } finally {
    delete process.env.TEST_OWM_KEY;
    delete process.env.TEST_PORT;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('server proxy, validation, upstream error normalization, and security guards', async () => {
  let lastUpstreamUrl = null;

  const mockUpstream = http.createServer((req, res) => {
    lastUpstreamUrl = req.url;
    const url = new URL(req.url, 'http://127.0.0.1');
    const q = url.searchParams.get('q');

    if (q === 'UnknownCityXYZ') {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ cod: '404', message: 'city not found' }));
      return;
    }

    if (q === 'BadKeyTrigger') {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ cod: 401, message: 'Invalid API key' }));
      return;
    }

    if (q === 'RateLimitTrigger') {
      res.statusCode = 429;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ cod: 429, message: 'Rate limit exceeded' }));
      return;
    }

    if (url.pathname === '/data/2.5/weather') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          name: 'Dhaka',
          sys: { country: 'BD', sunrise: 1700000000, sunset: 1700040000 },
          coord: { lat: 23.8103, lon: 90.4125 },
          timezone: 21600,
          dt: 1700020000,
          main: { temp: 27.4, feels_like: 28.9, temp_min: 25, temp_max: 29, humidity: 64, pressure: 1012 },
          wind: { speed: 3.6, deg: 135 },
          clouds: { all: 20 },
          visibility: 10000,
          weather: [{ id: 801, main: 'Clouds', description: 'few clouds', icon: '02d' }]
        })
      );
      return;
    }

    if (url.pathname === '/data/2.5/forecast') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ city: { name: 'Dhaka', timezone: 21600 }, list: [] }));
      return;
    }

    if (url.pathname === '/geo/1.0/direct') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify([{ name: 'Dhaka', country: 'BD', lat: 23.8103, lon: 90.4125 }]));
      return;
    }

    res.statusCode = 404;
    res.end('{}');
  });

  const upstreamBaseUrl = await listenServer(mockUpstream);
  const SECRET_KEY = 'super-secret-owm-test-key';
  const appServer = createAppServer({ apiKey: SECRET_KEY, baseUrl: upstreamBaseUrl });
  const appBaseUrl = await listenServer(appServer);

  const unconfiguredServer = createAppServer({ apiKey: '', baseUrl: upstreamBaseUrl });
  const unconfiguredUrl = await listenServer(unconfiguredServer);

  try {
    // 1. Health endpoint checks
    const healthRes = await fetch(`${appBaseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.deepEqual(healthJson, { ok: true, configured: true, provider: 'OpenWeatherMap', mode: 'proxy' });
    assert.equal(JSON.stringify(healthJson).includes(SECRET_KEY), false);

    const unconfHealthRes = await fetch(`${unconfiguredUrl}/api/health`);
    assert.equal((await unconfHealthRes.json()).configured, false);

    // 2. Unconfigured server refuses upstream calls with 503
    const missingKeyRes = await fetch(`${unconfiguredUrl}/api/weather?q=Dhaka`);
    assert.equal(missingKeyRes.status, 503);
    assert.equal((await missingKeyRes.json()).error, 'API_KEY_MISSING');

    // 3. Valid proxy requests inject appid server-side only
    const weatherRes = await fetch(`${appBaseUrl}/api/weather?q=Dhaka&units=metric`);
    assert.equal(weatherRes.status, 200);
    const weatherBody = await weatherRes.json();
    assert.equal(weatherBody.name, 'Dhaka');
    assert.ok(lastUpstreamUrl.includes(`appid=${SECRET_KEY}`));

    const geoRes = await fetch(`${appBaseUrl}/api/geocode?q=Dhaka`);
    assert.equal(geoRes.status, 200);
    const geoBody = await geoRes.json();
    assert.equal(geoBody[0].country, 'BD');

    // 4. Input validation checks
    const badCoordRes = await fetch(`${appBaseUrl}/api/weather?lat=120&lon=90`);
    assert.equal(badCoordRes.status, 400);
    assert.equal((await badCoordRes.json()).error, 'INVALID_COORDINATES');

    const missingCityRes = await fetch(`${appBaseUrl}/api/weather`);
    assert.equal(missingCityRes.status, 400);
    assert.equal((await missingCityRes.json()).error, 'MISSING_LOCATION');

    // 5. Upstream 404 and 401 never leak secret key
    const notFoundRes = await fetch(`${appBaseUrl}/api/weather?q=UnknownCityXYZ`);
    assert.equal(notFoundRes.status, 404);
    const notFoundText = await notFoundRes.text();
    assert.equal(notFoundText.includes(SECRET_KEY), false);

    const badKeyRes = await fetch(`${appBaseUrl}/api/weather?q=BadKeyTrigger`);
    assert.equal(badKeyRes.status, 401);
    const badKeyText = await badKeyRes.text();
    assert.equal(badKeyText.includes(SECRET_KEY), false);

    const rateLimitRes = await fetch(`${appBaseUrl}/api/weather?q=RateLimitTrigger`);
    assert.equal(rateLimitRes.status, 429);
    const rateLimitJson = await rateLimitRes.json();
    assert.equal(rateLimitJson.error, 'RATE_LIMITED');
    assert.equal(JSON.stringify(rateLimitJson).includes(SECRET_KEY), false);

    // 6. Method restrictions
    const postRes = await fetch(`${appBaseUrl}/api/weather?q=Dhaka`, { method: 'POST' });
    assert.equal(postRes.status, 405);

    // 7. Static security: dotfiles & encoded path traversal blocked, root files unreachable, index served with CSP
    const envAttempt = await fetch(`${appBaseUrl}/.env`);
    assert.equal(envAttempt.status, 403);

    const encodedTraversalStatus = await rawGetStatus(appBaseUrl, '/%2e%2e/package.json');
    assert.equal(encodedTraversalStatus, 403);

    const rawTraversalStatus = await rawGetStatus(appBaseUrl, '/../package.json');
    assert.equal(rawTraversalStatus, 403);

    const rootFileAttempt = await fetch(`${appBaseUrl}/package.json`);
    assert.equal(rootFileAttempt.status, 404);

    const htmlRes = await fetch(`${appBaseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(htmlRes.headers.get('content-security-policy')?.includes("default-src 'self'"));
  } finally {
    await closeServer(appServer);
    await closeServer(unconfiguredServer);
    await closeServer(mockUpstream);
  }
});

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: '',
    setHeader(key, value) {
      headers[key.toLowerCase()] = value;
    },
    end(chunk = '') {
      this.body += chunk;
    }
  };
}

test('Vercel serverless handlers (health, weather, forecast, geocode) work independently', async () => {
  const prevKey = process.env.OPENWEATHER_API_KEY;
  const prevFetch = globalThis.fetch;

  try {
    // Unconfigured environment checks
    delete process.env.OPENWEATHER_API_KEY;

    const healthUnconfRes = createMockRes();
    healthHandler({ method: 'GET' }, healthUnconfRes);
    assert.equal(healthUnconfRes.statusCode, 200);
    assert.equal(JSON.parse(healthUnconfRes.body).configured, false);

    const missingKeyRes = createMockRes();
    await weatherHandler({ method: 'GET', url: '/api/weather?q=Dhaka' }, missingKeyRes);
    assert.equal(missingKeyRes.statusCode, 503);
    assert.equal(JSON.parse(missingKeyRes.body).error, 'API_KEY_MISSING');

    // Configured environment with mocked fetch
    process.env.OPENWEATHER_API_KEY = 'vercel-test-secret';
    const seenUrls = [];
    globalThis.fetch = async url => {
      seenUrls.push(url);
      if (url.includes('/data/2.5/weather')) {
        return new Response(JSON.stringify({ name: 'Dhaka', main: { temp: 28 } }), { status: 200 });
      }
      if (url.includes('/data/2.5/forecast')) {
        return new Response(JSON.stringify({ city: { name: 'Dhaka' }, list: [] }), { status: 200 });
      }
      if (url.includes('/geo/1.0/direct')) {
        return new Response(JSON.stringify([{ name: 'Dhaka', country: 'BD', lat: 23.81, lon: 90.41 }]), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const healthConfRes = createMockRes();
    healthHandler({ method: 'GET' }, healthConfRes);
    assert.equal(healthConfRes.statusCode, 200);
    assert.equal(JSON.parse(healthConfRes.body).configured, true);

    const wRes = createMockRes();
    await weatherHandler({ method: 'GET', query: { q: 'Dhaka', units: 'metric' } }, wRes);
    assert.equal(wRes.statusCode, 200);
    assert.equal(JSON.parse(wRes.body).name, 'Dhaka');

    const fRes = createMockRes();
    await forecastHandler({ method: 'GET', url: '/api/forecast?lat=23.81&lon=90.41&units=imperial' }, fRes);
    assert.equal(fRes.statusCode, 200);
    assert.equal(JSON.parse(fRes.body).city.name, 'Dhaka');

    const gRes = createMockRes();
    await geocodeHandler({ method: 'GET', query: { q: 'Dhaka', limit: '3' } }, gRes);
    assert.equal(gRes.statusCode, 200);
    assert.equal(JSON.parse(gRes.body)[0].country, 'BD');

    assert.equal(seenUrls.length, 3);
    assert.ok(seenUrls.every(u => u.includes('appid=vercel-test-secret')));

    // Method rejection & validation
    const postGeoRes = createMockRes();
    await geocodeHandler({ method: 'POST', query: { q: 'Dhaka' } }, postGeoRes);
    assert.equal(postGeoRes.statusCode, 405);

    const badQueryRes = createMockRes();
    await forecastHandler({ method: 'GET', query: { q: '' } }, badQueryRes);
    assert.equal(badQueryRes.statusCode, 400);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.OPENWEATHER_API_KEY;
    else process.env.OPENWEATHER_API_KEY = prevKey;
  }
});
