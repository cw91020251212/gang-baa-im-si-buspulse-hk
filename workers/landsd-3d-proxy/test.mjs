import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './src/index.js';

const siteOrigin = 'https://cw91020251212.github.io';
const upstreamOrigin = 'https://data.map.gov.hk';
const env = {
  LANDSD_API_KEY: 'fixture-secret',
  LANDSD_RATE_LIMITER: { limit: async () => ({ success: true }) }
};
const request = (path = '/api/3d-data/3dtiles/f2/tileset.json', options = {}) => {
  const { headers = {}, ...init } = options;
  return new Request(`https://proxy.example${path}`, { ...init, headers: { Origin: siteOrigin, 'CF-Connecting-IP': '203.0.113.8', ...headers } });
};

async function withFetch(stub, fn) {
  const previous = globalThis.fetch;
  globalThis.fetch = stub;
  try { await fn(); } finally { globalThis.fetch = previous; }
}

test('proxies only the LandsD tiles path and adds the Worker secret upstream', async () => {
  await withFetch(async (url, init) => {
    assert.equal(String(url), `${upstreamOrigin}/api/3d-data/3dtiles/f2/tileset.json?version=2&key=fixture-secret`);
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('authorization'), null);
    return new Response('{"asset":{"version":"1.1"}}', { headers: { 'content-type': 'application/json', etag: '"tiles"' } });
  }, async () => {
    const response = await worker.fetch(request('/api/3d-data/3dtiles/f2/tileset.json?version=2'), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), siteOrigin);
    assert.match(response.headers.get('vary') || '', /Origin/i);
    assert.equal(response.headers.get('etag'), '"tiles"');
    assert.equal(await response.text(), '{"asset":{"version":"1.1"}}');
  });
});

test('rejects a caller-supplied key before making an upstream request', async () => {
  let called = false;
  await withFetch(async () => { called = true; return new Response(); }, async () => {
    const response = await worker.fetch(request('/api/3d-data/3dtiles/f2/tileset.json?key=attacker'), env);
    assert.equal(response.status, 400);
    assert.equal(called, false);
  });
});

test('rejects requests from other or missing origins', async () => {
  let called = false;
  await withFetch(async () => { called = true; return new Response(); }, async () => {
    const other = await worker.fetch(new Request('https://proxy.example/api/3d-data/3dtiles/f2/tileset.json', { headers: { Origin: 'https://attacker.example' } }), env);
    const missing = await worker.fetch(new Request('https://proxy.example/api/3d-data/3dtiles/f2/tileset.json'), env);
    assert.equal(other.status, 403);
    assert.equal(missing.status, 403);
    assert.equal(other.headers.get('access-control-allow-origin'), null);
    assert.equal(called, false);
  });
});

test('answers a valid preflight without contacting LandsD', async () => {
  let called = false;
  await withFetch(async () => { called = true; return new Response(); }, async () => {
    const response = await worker.fetch(request('/api/3d-data/3dtiles/f2/0/0.b3dm', {
      method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range' }
    }), env);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), siteOrigin);
    assert.match(response.headers.get('access-control-allow-methods') || '', /GET/);
    assert.match(response.headers.get('access-control-allow-headers') || '', /range/i);
    assert.equal(called, false);
  });
});

test('returns 429 for a client over its rate limit before contacting LandsD', async () => {
  let called = false;
  let rateLimitKey;
  const limitedEnv = {
    ...env,
    LANDSD_RATE_LIMITER: { limit: async ({ key }) => { rateLimitKey = key; return { success: false }; } }
  };
  await withFetch(async () => { called = true; return new Response(); }, async () => {
    const result = await worker.fetch(request(), limitedEnv);
    assert.equal(result.status, 429);
    assert.equal(result.headers.get('retry-after'), '10');
    assert.equal(result.headers.get('access-control-allow-origin'), siteOrigin);
    assert.equal(rateLimitKey, '203.0.113.8');
    assert.equal(called, false);
  });
});

test('fails closed when the rate-limit binding errors', async () => {
  let called = false;
  const brokenEnv = { ...env, LANDSD_RATE_LIMITER: { limit: async () => { throw new Error('counter unavailable'); } } };
  await withFetch(async () => { called = true; return new Response(); }, async () => {
    const result = await worker.fetch(request(), brokenEnv);
    assert.equal(result.status, 503);
    assert.equal(called, false);
    assert.doesNotMatch(await result.text(), /counter unavailable/);
  });
});

test('fails closed when the rate-limit binding is missing', async () => {
  let called = false;
  await withFetch(async () => { called = true; return new Response(); }, async () => {
    const result = await worker.fetch(request(), { LANDSD_API_KEY: env.LANDSD_API_KEY });
    assert.equal(result.status, 503);
    assert.equal(called, false);
  });
});

test('rejects requests without Cloudflare client IP metadata instead of sharing a fallback bucket', async () => {
  let called = false;
  await withFetch(async () => { called = true; return new Response(); }, async () => {
    const result = await worker.fetch(request('/api/3d-data/3dtiles/f2/tileset.json', {
      headers: { 'CF-Connecting-IP': '' }
    }), env);
    assert.equal(result.status, 403);
    assert.equal(called, false);
  });
});

test('supports HEAD and forwards only safe conditional/range headers', async () => {
  await withFetch(async (_url, init) => {
    assert.equal(init.method, 'HEAD');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('range'), 'bytes=0-99');
    assert.equal(headers.get('if-none-match'), '"old"');
    assert.equal(headers.get('cookie'), null);
    assert.equal(headers.get('authorization'), null);
    return new Response(null, { status: 200, headers: { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes' } });
  }, async () => {
    const response = await worker.fetch(request('/api/3d-data/3dtiles/f2/0/0.b3dm', {
      method: 'HEAD', headers: { Range: 'bytes=0-99', 'If-None-Match': '"old"', Cookie: 'private', Authorization: 'Bearer private' }
    }), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('accept-ranges'), 'bytes');
    assert.equal(await response.text(), '');
  });
});

test('rejects unsupported methods, paths, traversal, and malformed preflight', async () => {
  let called = false;
  await withFetch(async () => { called = true; return new Response(); }, async () => {
    const put = await worker.fetch(request('/api/3d-data/3dtiles/f2/tileset.json', { method: 'PUT' }), env);
    const otherPath = await worker.fetch(request('/proxy?x=1'), env);
    const traversal = await worker.fetch(request('/api/3d-data/3dtiles/f2/%2e%2e/secret'), env);
    const badPreflight = await worker.fetch(request('/api/3d-data/3dtiles/f2/tileset.json', {
      method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST' }
    }), env);
    assert.equal(put.status, 405);
    assert.equal(otherPath.status, 404);
    assert.equal(traversal.status, 404);
    assert.equal(badPreflight.status, 405);
    assert.equal(called, false);
  });
});

test('fails closed when the Worker secret is absent and hides upstream errors', async () => {
  let called = false;
  await withFetch(async () => { called = true; throw new Error('upstream details include private material'); }, async () => {
    const missingSecret = await worker.fetch(request(), {});
    const failedUpstream = await worker.fetch(request(), env);
    assert.equal(missingSecret.status, 503);
    assert.equal(called, true);
    assert.equal(failedUpstream.status, 502);
    assert.doesNotMatch(await failedUpstream.text(), /private material|fixture-secret/);
  });
});

test('does not expose credentials echoed by an upstream HTTP error', async () => {
  await withFetch(async () => new Response('Error fetching ?key=fixture-secret', { status: 403 }), async () => {
    const result = await worker.fetch(request(), env);
    assert.equal(result.status, 403);
    assert.equal(result.headers.get('access-control-allow-origin'), siteOrigin);
    assert.doesNotMatch(await result.text(), /fixture-secret/);
  });
});

test('proxies LandsD tile filenames containing plus signs without changing the path', async () => {
  const expected = '/api/3d-data/3dtiles/f2/1/Data/Tile_%2B080_%2B244/Tile_%2B080_%2B244_L17_00.json';
  await withFetch(async url => {
    assert.equal(new URL(url).pathname, expected);
    return new Response('{"asset":{"version":"1.1"}}');
  }, async () => {
    const result = await worker.fetch(request('/api/3d-data/3dtiles/f2/1/Data/Tile_+080_+244/Tile_+080_+244_L17_00.json'), env);
    assert.equal(result.status, 200);
  });
});
