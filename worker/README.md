# Aozora fetch proxy (optional)

The reader first downloads works from the GitHub mirror
(`raw.githubusercontent.com/takahashim/aozorabunko_html`), which allows cross-origin requests but
stopped updating in 2023. `www.aozora.gr.jp` sends no CORS header, so a browser app can't read it
directly. This tiny Cloudflare Worker fills the gap for newer works.

What it does:

- `GET /?url=https://www.aozora.gr.jp/cards/<digits>/files/<name>.html`: fetches that file and returns
  the raw bytes unchanged (Shift_JIS; the app decodes them).
- Rejects every other URL with 400: other hosts, card pages, zip files, `http://`.
- Sends `Access-Control-Allow-Origin` only for `ALLOWED_ORIGIN` (default `https://drewsz.github.io`;
  a comma-separated list is accepted, e.g. `https://drewsz.github.io, http://localhost:5173`).
- Caps files at 15 MB (413), and passes on 404s from Aozora as 404.
- Caches each work at the edge for 30 days (Cache API, plus `cf.cacheTtl` on the upstream fetch),
  so the same work is fetched from Aozora only once.

## Deploy

Needs a free Cloudflare account and Node.js.

```sh
cd worker
npx wrangler login              # opens the browser once
npx wrangler deploy             # prints https://aozora-proxy.<your-subdomain>.workers.dev
```

To allow another origin (for example the Vite dev server), edit `ALLOWED_ORIGIN` in `wrangler.toml`
and deploy again, or set it in the Cloudflare dashboard (Workers → aozora-proxy → Settings → Variables).

Check it:

```sh
curl -sI "https://aozora-proxy.<your-subdomain>.workers.dev/?url=https%3A%2F%2Fwww.aozora.gr.jp%2Fcards%2F000196%2Ffiles%2F975_15935.html"
# HTTP/2 200, access-control-allow-origin: https://drewsz.github.io
```

Then paste `https://aozora-proxy.<your-subdomain>.workers.dev` into the app's
**Settings → Fetch proxy**. The app uses the proxy only when the GitHub mirror doesn't have the work.

Notes:

- Cloudflare may not honour the Cache API on a `*.workers.dev` address; the `cf.cacheTtl` option on
  the upstream fetch caches regardless. Bind the worker to a custom domain if you want both.
- The free plan's 100,000 requests a day are far more than one reader needs.
- Local test: `npx wrangler dev`, then request `http://localhost:8787/?url=…`.
