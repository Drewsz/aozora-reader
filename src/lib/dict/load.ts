// OWNER: dict agent. One-time JMdict + KANJIDIC import into IndexedDB ("aozora-dict"), via a Web Worker.
import { deleteDB } from 'idb';
import type { DictStatus, DictVariant } from '../../types';
import { DICT_DB_NAME, closeDictDb, openDictDb, readStatus } from './db';
import type { DictManifest } from './format';
import type { ImportReply, ImportRequest } from './import.worker';

export type DictProgress = { phase: 'download' | 'import'; loaded: number; total?: number };

/** Absolute URL of the folder holding manifest.json and the data files (works for any Vite base). */
export function dictBaseUrl(): string {
  return new URL(`${import.meta.env.BASE_URL}dict/`, globalThis.location?.href ?? 'http://localhost/').href;
}

let active: { worker: Worker; finish: (err?: Error) => void } | null = null;

/**
 * Downloads the variant's files and replaces whatever dictionary is installed (common <-> full).
 * Rejects with an AbortError DOMException when `signal` aborts; the partial data is removed and the
 * dictionary then reads as not installed. A failed download leaves the old dictionary in place.
 */
export async function importDictionary(
  variant: DictVariant,
  onProgress?: (p: DictProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new DOMException('Dictionary import aborted', 'AbortError');
  if (active) throw new Error('A dictionary download is already running');
  const worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<void>((resolve, reject) => {
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (err?: Error) => {
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
      if (active?.worker === worker) active = null;
      if (err) reject(err);
      else resolve();
    };
    const onAbort = () => {
      worker.postMessage({ type: 'abort' } satisfies ImportRequest);
      // the worker clears partial data and replies; don't wait forever if it is stuck
      killTimer = setTimeout(() => finish(new DOMException('Dictionary import aborted', 'AbortError')), 5000);
    };
    active = { worker, finish };
    worker.onmessage = (ev: MessageEvent<ImportReply>) => {
      const m = ev.data;
      if (m.type === 'progress') onProgress?.(m.progress);
      else if (m.type === 'done') finish();
      else if (m.type === 'error')
        finish(m.name === 'AbortError' ? new DOMException(m.message, 'AbortError') : new Error(m.message));
    };
    worker.onerror = (ev) => {
      ev.preventDefault();
      finish(new Error(ev.message || 'Dictionary import failed'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.postMessage({ type: 'start', variant, baseUrl: dictBaseUrl() } satisfies ImportRequest);
  });
}

export async function dictStatus(): Promise<DictStatus> {
  try {
    return await readStatus(await openDictDb());
  } catch {
    return { installed: false }; // IndexedDB unavailable
  }
}

/** Deletes the whole dictionary database (cancelling a running import first). */
export async function removeDictionary(): Promise<void> {
  active?.finish(new DOMException('Dictionary removed', 'AbortError'));
  await closeDictDb();
  await deleteDB(DICT_DB_NAME);
}

let manifestPromise: Promise<DictManifest> | null = null;

/** The shipped dict/manifest.json (cached after the first successful fetch). */
export function fetchDictManifest(): Promise<DictManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch(new URL('manifest.json', dictBaseUrl()), { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(`Dictionary manifest unavailable (HTTP ${r.status})`);
      return r.json() as Promise<DictManifest>;
    });
    manifestPromise.catch(() => (manifestPromise = null));
  }
  return manifestPromise;
}

/** Approximate download sizes in bytes, read from dict/manifest.json. */
export async function dictDownloadSizes(): Promise<Record<DictVariant, number> | null> {
  try {
    const m = await fetchDictManifest();
    return {
      common: m.variants.common.bytes + m.kanji.bytes,
      full: m.variants.full.bytes + m.kanji.bytes,
    };
  } catch {
    return null;
  }
}
