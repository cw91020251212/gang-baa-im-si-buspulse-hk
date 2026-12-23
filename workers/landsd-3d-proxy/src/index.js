const SITE_ORIGIN = 'https://cw91020251212.github.io';
const PROXY_PREFIX = '/api/3d-data/3dtiles/f2/';
const UPSTREAM_BASE = 'https://data.map.gov.hk';
const UPSTREAM_PREFIX = '/api/3d-data/3dtiles/f2/';
const ALLOWED_HEADERS = ['accept', 'if-none-match', 'if-modified-since', 'range'];
const EXPOSED_HEADERS = ['accept-ranges', 'content-range', 'content-type', 'etag', 'last-modified', 'cache-control'];
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': SITE_ORIGIN,
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept, If-None-Match, If-Modified-Since, Range',
  'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Range, ETag, Last-Modified',
  'Access-Control-Max-Age': '600',
  'Vary': 'Origin'
};

function response(status, body, cors = false, extra = {}) {
  const headers = new Headers({ 'Cache-Control': 'no-store', ...extra });
  if (cors) for (const [name, value] of Object.entries(CORS_HEADERS)) headers.set(name, value);
  return new Response(body, { status, headers });
}

function safePath(pathname) {
  if (!pathname.startsWith(PROXY_PREFIX)) return null;
  const path = pathname.slice(PROXY_PREFIX.length);
  if (!path || path.length > 2048) return false;
  const parts = path.split('/');
  if (parts.length > 32) return false;
  try {
    const decoded = parts.map(part => decodeURIComponent(part));
    if (decoded.some(part => !/^[A-Za-z0-9][A-Za-z0-9._~+-]{0,127}$/.test(part))) return false;
    return decoded.map(part => encodeURIComponent(part)).join('/');
  } catch {
    return false;
  }
}

function preflight(request) {
  const method = request.headers.get('Access-Control-Request-Method');
  if (method !== 'GET' && method !== 'HEAD') return response(405, 'Method not allowed', true, { Allow: 'GET, HEAD, OPTIONS' });
  const requested = (request.headers.get('Access-Control-Request-Headers') || '')
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  if (requested.some(value => !ALLOWED_HEADERS.includes(value))) return response(400, 'Invalid request headers', true);
  return response(204, null, true);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (origin !== SITE_ORIGIN) return response(403, 'Forbidden');

    const target = new URL(request.url);
    const path = safePath(target.pathname);
    if (path === null) return response(404, 'Not found', true);
    if (path === false) return response(400, 'Invalid path', true);
    if (target.searchParams.has('key')) return response(400, 'Invalid query', true);

    if (request.method === 'OPTIONS') return preflight(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return response(405, 'Method not allowed', true, { Allow: 'GET, HEAD, OPTIONS' });
    }
    if (typeof env.LANDSD_API_KEY !== 'string' || !env.LANDSD_API_KEY) return response(503, 'Service unavailable', true);

    const clientIp = request.headers.get('CF-Connecting-IP')?.trim();
    if (!clientIp) return response(403, 'Forbidden', true);
    if (typeof env.LANDSD_RATE_LIMITER?.limit !== 'function') return response(503, 'Service unavailable', true);
    try {
      const { success } = await env.LANDSD_RATE_LIMITER.limit({ key: clientIp });
      if (!success) return response(429, 'Too many requests', true, { 'Retry-After': '10' });
    } catch {
      return response(503, 'Service unavailable', true);
    }

    const upstream = new URL(`${UPSTREAM_PREFIX}${path}`, UPSTREAM_BASE);
    target.searchParams.forEach((value, name) => upstream.searchParams.append(name, value));
    upstream.searchParams.set('key', env.LANDSD_API_KEY);
    const headers = new Headers();
    for (const name of ALLOWED_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }

    try {
      const result = await fetch(upstream, { method: request.method, headers, redirect: 'error' });
      if (result.status >= 400) return response(result.status, request.method === 'HEAD' ? null : 'Upstream request failed', true);
      const safeHeaders = new Headers();
      for (const name of EXPOSED_HEADERS) {
        const value = result.headers.get(name);
        if (value !== null) safeHeaders.set(name, value);
      }
      for (const [name, value] of Object.entries(CORS_HEADERS)) safeHeaders.set(name, value);
      return new Response(result.body, { status: result.status, headers: safeHeaders });
    } catch {
      return response(502, 'Upstream unavailable', true);
    }
  }
};
