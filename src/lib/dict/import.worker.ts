// OWNER: dict agent. Dictionary import off the main thread: fetch, gunzip, parse, write IndexedDB.
import type { DictVariant } from '../../types';
import type { DictProgress } from './load';
import { closeDictDb, openDictDb, runImport, type InstalledStatus } from './db';
import type { DictManifest } from './format';

export type ImportRequest = { type: 'start'; variant: DictVariant; baseUrl: string } | { type: 'abort' };
export type ImportReply =
  | { type: 'progress'; progress: DictProgress }
  | { type: 'done'; status: InstalledStatus }
  | { type: 'error'; name: string; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: ImportReply) => scope.postMessage(m);
let controller: AbortController | null = null;

async function fetchBytes(url: string, onBytes: (n: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}) for ${url}`);
  if (!res.body) {
    const b = new Uint8Array(await res.arrayBuffer());
    onBytes(b.length);
    return b;
  }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function start(variant: DictVariant, baseUrl: string) {
  controller = new AbortController();
  const signal = controller.signal;
  try {
    const res = await fetch(new URL('manifest.json', baseUrl), { signal, cache: 'no-cache' });
    if (!res.ok) throw new Error(`Dictionary manifest unavailable (HTTP ${res.status})`);
    const manifest = (await res.json()) as DictManifest;
    const db = await openDictDb();
    const v = encodeURIComponent(manifest.version);
    const status = await runImport({
      db,
      manifest,
      variant,
      signal,
      // ?v= busts HTTP caches across deploys (file names are not versioned)
      fetchFile: (name, onBytes, s) => fetchBytes(new URL(`${name}?v=${v}`, baseUrl).href, onBytes, s),
      onProgress: (progress) => post({ type: 'progress', progress }),
    });
    post({ type: 'done', status });
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    post({ type: 'error', name: signal.aborted ? 'AbortError' : err.name, message: err.message });
  } finally {
    controller = null;
    await closeDictDb();
  }
}

scope.onmessage = (ev: MessageEvent<ImportRequest>) => {
  const msg = ev.data;
  if (msg.type === 'abort') controller?.abort();
  else if (msg.type === 'start' && !controller) void start(msg.variant, msg.baseUrl);
};
