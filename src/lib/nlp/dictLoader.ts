// OWNER: nlp agent. Downloads the kuromoji dictionary into Cache Storage and decompresses it.
// Runs in the tokeniser worker. Offline use depends only on our own cache, not the service worker.
import { gunzipSync } from 'fflate';
import {
  DICT_FILES,
  type DictFileName,
  fileSize,
  openDictCache,
  readManifest,
  totalSize,
} from './dictConfig';

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  if (u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength && u8.buffer instanceof ArrayBuffer) {
    return u8.buffer;
  }
  return u8.slice().buffer as ArrayBuffer;
}

function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** An HTML page (e.g. an SPA fallback for a missing file) instead of dictionary data. */
function looksLikeHtml(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html');
}

/**
 * Gunzip dictionary bytes. Bytes that don't start with the gzip magic (1f 8b) are taken as already
 * decompressed (a server that sent Content-Encoding: gzip lets the browser inflate them).
 */
export async function gunzipIfNeeded(bytes: Uint8Array): Promise<ArrayBuffer> {
  if (!isGzip(bytes)) {
    if (looksLikeHtml(bytes)) throw new Error('Expected dictionary data but got an HTML page');
    return toArrayBuffer(bytes);
  }
  if (typeof DecompressionStream === 'function') {
    try {
      const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).arrayBuffer();
    } catch {
      /* fall back to fflate */
    }
  }
  return toArrayBuffer(gunzipSync(bytes));
}

async function readBody(res: Response, onBytes: (n: number) => void): Promise<Uint8Array> {
  if (!res.body) {
    const all = new Uint8Array(await res.arrayBuffer());
    onBytes(all.byteLength);
    return all;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.byteLength;
    onBytes(n);
  }
  const out = new Uint8Array(n);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** One file, decompressed: from the cache if present and valid, else downloaded and then cached. */
async function loadFile(
  url: string,
  cache: Cache | null,
  onBytes: (n: number) => void,
): Promise<ArrayBuffer> {
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) {
        const bytes = new Uint8Array(await hit.arrayBuffer());
        const data = await gunzipIfNeeded(bytes);
        onBytes(bytes.byteLength);
        return data;
      }
    } catch {
      await cache.delete(url).catch(() => false); // corrupt entry: download again
    }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download ${url.slice(url.lastIndexOf('/') + 1)} (HTTP ${res.status})`);
  const bytes = await readBody(res, onBytes);
  const data = await gunzipIfNeeded(bytes); // validate before caching
  if (cache) {
    // Store exactly the bytes received (normally still gzipped, ~18 MB in total).
    await cache
      .put(url, new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'Content-Type': 'application/octet-stream' } }))
      .catch(() => {}); // quota errors: still usable for this session
  }
  return data;
}

/**
 * Load all dictionary files (Cache Storage first, else network) and return them decompressed.
 * onProgress reports bytes of the (compressed) files, cached files counting as loaded.
 */
export async function loadDictionaryBuffers(
  baseUrl: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Record<DictFileName, ArrayBuffer>> {
  const cache = await openDictCache();
  const manifest = await readManifest(baseUrl, cache);
  const total = totalSize(manifest);
  const loaded = new Map<DictFileName, number>();
  let lastReport = 0;
  const report = (force: boolean) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastReport < 100) return;
    lastReport = now;
    let sum = 0;
    for (const n of loaded.values()) sum += n;
    onProgress(Math.min(sum, total), total);
  };
  report(true);

  const entries = await Promise.all(
    DICT_FILES.map(async (name) => {
      const size = fileSize(manifest, name);
      const data = await loadFile(baseUrl + name, cache, (n) => {
        loaded.set(name, Math.min(n, size));
        report(false);
      });
      loaded.set(name, size);
      report(false);
      return [name, data] as const;
    }),
  );
  onProgress?.(total, total);
  return Object.fromEntries(entries) as Record<DictFileName, ArrayBuffer>;
}
