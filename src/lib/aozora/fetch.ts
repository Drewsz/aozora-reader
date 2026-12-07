// OWNER: aozora agent. Fetch the raw bytes of a work: mirror first, then the optional proxy.
import type { AozoraLink } from '../../types';
import { mirrorUrl, proxyUrl } from './url';

export class FetchWorkError extends Error {
  constructor(
    public kind: 'offline' | 'not-found' | 'network' | 'too-large',
    message: string,
  ) {
    super(message);
    this.name = 'FetchWorkError';
  }
}

/** Largest file we accept (the biggest Aozora XHTML files are a few MB). */
export const MAX_WORK_BYTES = 15 * 1024 * 1024;

type Opts = { proxyBase?: string; signal?: AbortSignal; onProgress?: (loaded: number, total?: number) => void };

type Attempt = { ok: true; bytes: ArrayBuffer } | { ok: false; status?: number; error?: unknown };

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
const isAbort = (e: unknown) => (e as { name?: unknown } | null)?.name === 'AbortError';

function tooLarge(): FetchWorkError {
  return new FetchWorkError('too-large', `This file is larger than ${MAX_WORK_BYTES / 1024 / 1024} MB and can't be imported.`);
}

/** Read the body, reporting progress and enforcing the size cap. */
async function readBody(res: Response, opts: Opts): Promise<ArrayBuffer> {
  const header = Number(res.headers.get('content-length'));
  // Content-Length is the *transfer* size (gzip on the mirror), so it is only a hint for progress.
  let total = Number.isFinite(header) && header > 0 ? header : undefined;
  if (total !== undefined && total > MAX_WORK_BYTES) throw tooLarge();

  if (!res.body) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_WORK_BYTES) throw tooLarge();
    opts.onProgress?.(buf.byteLength, buf.byteLength);
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  opts.onProgress?.(0, total);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    loaded += value.byteLength;
    if (loaded > MAX_WORK_BYTES) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
    if (total !== undefined && loaded > total) total = undefined; // compressed length: stop pretending
    opts.onProgress?.(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out.buffer as ArrayBuffer;
}

async function attempt(url: string, opts: Opts): Promise<Attempt> {
  let res: Response;
  try {
    res = await fetch(url, { signal: opts.signal });
  } catch (error) {
    if (isAbort(error)) throw error;
    return { ok: false, error };
  }
  if (!res.ok) {
    res.body?.cancel().catch(() => {});
    return { ok: false, status: res.status };
  }
  try {
    return { ok: true, bytes: await readBody(res, opts) };
  } catch (error) {
    if (isAbort(error) || error instanceof FetchWorkError) throw error;
    return { ok: false, error };
  }
}

function describe(a: Attempt): string {
  if (a.ok) return 'ok';
  if (a.status) return `HTTP ${a.status}`;
  return a.error instanceof Error ? a.error.message : 'network error';
}

/**
 * Download a work's XHTML bytes. Tries the GitHub mirror, then `<proxyBase>/?url=…` when a proxy is set.
 * Throws FetchWorkError (kind offline / not-found / network / too-large); an AbortError from `signal` is rethrown as is.
 */
export async function fetchWorkBytes(link: AozoraLink, opts: Opts = {}): Promise<ArrayBuffer> {
  if (isOffline()) {
    throw new FetchWorkError('offline', "You're offline. Connect to the internet to add a new work (saved works still open offline).");
  }

  const mirror = await attempt(mirrorUrl(link), opts);
  if (mirror.ok) return mirror.bytes;

  opts.signal?.throwIfAborted();
  const proxyBase = opts.proxyBase?.trim();
  if (!proxyBase) {
    if (isOffline()) throw new FetchWorkError('offline', "You're offline. Connect to the internet to add a new work.");
    if (mirror.status === 404) {
      throw new FetchWorkError(
        'not-found',
        "This work isn't in the GitHub mirror of Aozora Bunko (last updated in 2023), so newer works can't be fetched directly. " +
          'Set a fetch proxy in Settings to download it from aozora.gr.jp.',
      );
    }
    throw new FetchWorkError(
      'network',
      `Couldn't download the work from the GitHub mirror (${describe(mirror)}). Check your connection and try again, or set a fetch proxy in Settings.`,
    );
  }

  opts.onProgress?.(0, undefined);
  const proxied = await attempt(proxyUrl(link, proxyBase), opts);
  if (proxied.ok) return proxied.bytes;

  if (isOffline()) throw new FetchWorkError('offline', "You're offline. Connect to the internet to add a new work.");
  if (proxied.status === 404) {
    throw new FetchWorkError(
      'not-found',
      'Aozora Bunko has no file at this link (404 from both the GitHub mirror and the proxy). Check that the link is correct.',
    );
  }
  throw new FetchWorkError(
    'network',
    `Couldn't download the work: the GitHub mirror failed (${describe(mirror)}) and so did the fetch proxy (${describe(proxied)}). ` +
      'Check your connection and the proxy address in Settings.',
  );
}
