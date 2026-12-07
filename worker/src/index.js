// Aozora fetch proxy (Cloudflare Worker).
// GET /?url=https://www.aozora.gr.jp/cards/<digits>/files/<name>.html
// Returns the file's raw bytes (Shift_JIS, untouched) with a CORS header for the reader app.
// Only Aozora work files are proxied; everything else is rejected.

const MAX_BYTES = 15 * 1024 * 1024;
const CACHE_TTL = 30 * 24 * 60 * 60; // works almost never change: cache a month at the edge
const DEFAULT_ORIGIN = 'https://drewsz.github.io';
const WORK_URL = /^https:\/\/www\.aozora\.gr\.jp\/cards\/(\d+)\/files\/([A-Za-z0-9_-]+)\.html$/;

/** ALLOWED_ORIGIN may be a comma-separated list; echo the caller's origin when it is on the list. */
function corsHeaders(request, env) {
  const allowed = String(env.ALLOWED_ORIGIN || DEFAULT_ORIGIN)
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const origin = request.headers.get('Origin');
  return {
    'Access-Control-Allow-Origin': origin && allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function textResponse(status, message, cors) {
  return new Response(message, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
}

/** Read a body stream into one buffer, or return null once it passes `max` bytes. */
async function readCapped(body, max) {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET' && request.method !== 'HEAD') return textResponse(405, 'Method not allowed', cors);

    const self = new URL(request.url);
    const m = WORK_URL.exec((self.searchParams.get('url') || '').trim());
    if (!m) {
      return textResponse(400, 'Expected ?url=https://www.aozora.gr.jp/cards/<digits>/files/<name>.html', cors);
    }
    const target = `https://www.aozora.gr.jp/cards/${m[1]}/files/${m[2]}.html`;

    // Edge cache keyed on our own URL (the Cache API needs a key on this worker's host).
    const cache = caches.default;
    const cacheKey = new Request(`${self.origin}/?url=${encodeURIComponent(target)}`, { method: 'GET' });
    let cached = await cache.match(cacheKey);

    if (!cached) {
      let upstream;
      try {
        upstream = await fetch(target, {
          headers: { 'User-Agent': 'aozora-reader-proxy (personal reading app)' },
          cf: { cacheTtl: CACHE_TTL, cacheEverything: true }, // also caches the subrequest on workers.dev
        });
      } catch {
        return textResponse(502, 'Could not reach www.aozora.gr.jp', cors);
      }
      if (upstream.status === 404) return textResponse(404, 'Not found on www.aozora.gr.jp', cors);
      if (!upstream.ok) return textResponse(502, `www.aozora.gr.jp answered ${upstream.status}`, cors);
      if (Number(upstream.headers.get('Content-Length') || 0) > MAX_BYTES) return textResponse(413, 'File too large', cors);

      const bytes = await readCapped(upstream.body, MAX_BYTES);
      if (!bytes) return textResponse(413, 'File too large', cors);

      cached = new Response(bytes, {
        headers: {
          // Keep it opaque: the app sniffs the Shift_JIS declaration itself.
          'Content-Type': 'application/octet-stream',
          'Cache-Control': `public, max-age=${CACHE_TTL}`,
        },
      });
      ctx.waitUntil(cache.put(cacheKey, cached.clone()));
    }

    const headers = new Headers(cached.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(request.method === 'HEAD' ? null : cached.body, { status: 200, headers });
  },
};
