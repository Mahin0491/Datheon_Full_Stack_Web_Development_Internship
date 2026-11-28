import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getOpenWeatherApiKey, loadEnvFiles } from './api/_lib/env.js';
import {
  fetchOpenWeather,
  sendJson,
  validateGeocodeQuery,
  validateLocationQuery
} from './api/_lib/openweather.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
});

const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data:",
    "connect-src 'self' https://api.openweathermap.org",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; ')
});

function parseQuery(searchParams) {
  const query = {};
  for (const [key, value] of searchParams.entries()) {
    query[key] = value;
  }
  return query;
}

function applySecurityHeaders(res) {
  for (const [header, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(header, value);
  }
}

/**
 * Resolves a request pathname safely inside `publicDir`, blocking dotfiles and traversal.
 * @param {string} pathname
 * @param {string} publicRoot
 * @returns {string | null}
 */
function resolveSafePublicPath(pathname, publicRoot) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (decoded.includes('\0')) return null;

  const cleanRel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const segments = cleanRel.split(/[/\\]+/).filter(Boolean);

  if (segments.some(seg => seg === '..' || seg === '.' || seg.startsWith('.'))) {
    return null;
  }

  const candidate = path.resolve(publicRoot, ...segments);
  if (candidate !== publicRoot && !candidate.startsWith(publicRoot + path.sep)) {
    return null;
  }

  return candidate;
}

function serveStaticFile(req, res, pathname, publicRoot) {
  const resolved = resolveSafePublicPath(pathname, publicRoot);
  if (!resolved) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=300';

  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    }
    res.end('Internal server error');
  });
  stream.pipe(res);
}

/**
 * Creates the HTTP server for local full-stack execution and integration testing.
 * @param {object} [options]
 * @param {string} [options.publicDir]
 * @param {string} [options.apiKey]
 * @param {string} [options.baseUrl]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createAppServer(options = {}) {
  const publicRoot = path.resolve(options.publicDir || path.join(__dirname, 'public'));

  return http.createServer(async (req, res) => {
    applySecurityHeaders(res);

    const rawUrl = req.url || '/';
    const rawPathname = rawUrl.split('?')[0];
    const requestUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
    const { pathname, searchParams } = requestUrl;

    if (pathname.startsWith('/api/')) {
      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' }, { Allow: 'GET' });
      }

      const query = parseQuery(searchParams);

      if (pathname === '/api/health') {
        const configured = Boolean(getOpenWeatherApiKey(options.apiKey));
        return sendJson(
          res,
          200,
          { ok: true, configured, provider: 'OpenWeatherMap', mode: 'proxy' },
          { 'Cache-Control': 'no-store' }
        );
      }

      if (pathname === '/api/weather' || pathname === '/api/forecast') {
        const validation = validateLocationQuery(query);
        if (!validation.ok) {
          return sendJson(
            res,
            validation.status,
            { error: validation.code, message: validation.message },
            { 'Cache-Control': 'no-store' }
          );
        }

        const result = await fetchOpenWeather({
          endpoint: pathname === '/api/weather' ? '/data/2.5/weather' : '/data/2.5/forecast',
          params: validation.params,
          apiKey: options.apiKey,
          baseUrl: options.baseUrl,
          fetchImpl: options.fetchImpl
        });
        return sendJson(res, result.status, result.body, result.headers);
      }

      if (pathname === '/api/geocode') {
        const validation = validateGeocodeQuery(query);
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
          params: validation.params,
          apiKey: options.apiKey,
          baseUrl: options.baseUrl,
          fetchImpl: options.fetchImpl
        });
        return sendJson(res, result.status, result.body, result.headers);
      }

      return sendJson(res, 404, { error: 'NOT_FOUND', message: 'API route not found.' }, { 'Cache-Control': 'no-store' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      res.end('Method Not Allowed');
      return;
    }

    serveStaticFile(req, res, rawPathname, publicRoot);
  });
}

const isEntrypoint = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  loadEnvFiles(__dirname);
  const port = Number(process.env.PORT) || 3000;
  const server = createAppServer();
  server.listen(port, () => {
    const keyReady = Boolean(getOpenWeatherApiKey());
    console.log(`Weather Telemetry server running at http://localhost:${port}`);
    console.log(`OpenWeatherMap API key status: ${keyReady ? 'CONFIGURED' : 'NOT CONFIGURED (set OPENWEATHER_API_KEY in .env)'}`);
  });
}
