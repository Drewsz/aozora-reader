// OWNER: dict agent. The 'aozora-dict' IndexedDB database (separate from the library DB) and the
// import write path, shared by the import worker and the tests.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DictStatus, DictVariant, KanjiInfo } from '../../types';
import type { DictProgress } from './load';
import {
  SUPPORTED_FORMAT,
  decodeKanji,
  parseGzJson,
  toStoredEntry,
  type CompactEntry,
  type CompactKanji,
  type DictManifest,
  type StoredEntry,
} from './format';

export const DICT_DB_NAME = 'aozora-dict';
export const DICT_DB_VERSION = 1;
export const BATCH_SIZE = 2000;

export type InstalledStatus = Extract<DictStatus, { installed: true }>;

export interface DictSchema extends DBSchema {
  entries: { key: number; value: StoredEntry; indexes: { k: string; r: string } };
  kanji: { key: string; value: KanjiInfo };
  /** 'status' -> InstalledStatus (written last), 'tags' -> Record<string, string> */
  meta: { key: string; value: unknown };
}

export type DictDB = IDBPDatabase<DictSchema>;

let dbPromise: Promise<DictDB> | null = null;

/** Opens (and caches) the dictionary database, creating the schema on first use. */
export function openDictDb(): Promise<DictDB> {
  if (!dbPromise) {
    const p = openDB<DictSchema>(DICT_DB_NAME, DICT_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('entries')) {
          const entries = db.createObjectStore('entries', { keyPath: 'id' });
          entries.createIndex('k', 'k', { multiEntry: true });
          entries.createIndex('r', 'r', { multiEntry: true });
        }
        if (!db.objectStoreNames.contains('kanji')) db.createObjectStore('kanji', { keyPath: 'c' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      },
      blocking() {
        // Someone wants to delete or upgrade the database: get out of the way.
        void p.then((db) => db.close());
        if (dbPromise === p) dbPromise = null;
      },
      terminated() {
        if (dbPromise === p) dbPromise = null;
      },
    });
    dbPromise = p;
    p.catch(() => {
      if (dbPromise === p) dbPromise = null;
    });
  }
  return dbPromise;
}

/** Closes the cached connection (needed before deleting the database). */
export async function closeDictDb(): Promise<void> {
  const p = dbPromise;
  dbPromise = null;
  if (p) {
    try {
      (await p).close();
    } catch {
      // never opened
    }
  }
}

export async function readStatus(db: DictDB): Promise<DictStatus> {
  const s = (await db.get('meta', 'status')) as InstalledStatus | undefined;
  if (!s || !s.installed) return { installed: false };
  return {
    installed: true,
    variant: s.variant,
    version: s.version,
    entryCount: s.entryCount,
    kanjiCount: s.kanjiCount,
    installedAt: s.installedAt,
  };
}

/** Removes every record; the status goes first so a crash mid-way reads as "not installed". */
export async function clearDict(db: DictDB): Promise<void> {
  const tx = db.transaction(['meta', 'entries', 'kanji'], 'readwrite');
  await Promise.all([
    tx.objectStore('meta').clear(),
    tx.objectStore('entries').clear(),
    tx.objectStore('kanji').clear(),
    tx.done,
  ]);
}

async function putAll<N extends 'entries' | 'kanji'>(db: DictDB, store: N, values: DictSchema[N]['value'][]) {
  const tx = db.transaction(store, 'readwrite', { durability: 'relaxed' });
  const os = tx.objectStore(store);
  await Promise.all([...values.map((v) => os.put(v)), tx.done]);
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new DOMException('Dictionary import aborted', 'AbortError');
  }
}

/** Writes compact entries in transactions of `batchSize`. Returns the number written. */
export async function writeEntries(
  db: DictDB,
  entries: CompactEntry[],
  opts: { batchSize?: number; signal?: AbortSignal; onBatch?: (n: number) => void } = {},
): Promise<number> {
  const size = opts.batchSize ?? BATCH_SIZE;
  for (let i = 0; i < entries.length; i += size) {
    throwIfAborted(opts.signal);
    const batch = entries.slice(i, i + size).map(toStoredEntry);
    await putAll(db, 'entries', batch);
    opts.onBatch?.(batch.length);
  }
  return entries.length;
}

export async function writeKanji(
  db: DictDB,
  chars: CompactKanji[],
  opts: { batchSize?: number; signal?: AbortSignal; onBatch?: (n: number) => void } = {},
): Promise<number> {
  const size = opts.batchSize ?? BATCH_SIZE;
  for (let i = 0; i < chars.length; i += size) {
    throwIfAborted(opts.signal);
    const batch = chars.slice(i, i + size).map(decodeKanji);
    await putAll(db, 'kanji', batch);
    opts.onBatch?.(batch.length);
  }
  return chars.length;
}

export async function writeMeta(db: DictDB, status: InstalledStatus, tags?: Record<string, string>): Promise<void> {
  const tx = db.transaction('meta', 'readwrite');
  await Promise.all([
    tags ? tx.store.put(tags, 'tags') : undefined,
    tx.store.put(status, 'status'),
    tx.done,
  ]);
}

/** Fetches one file by manifest name, reporting received bytes as they arrive. */
export type FetchFile = (name: string, onBytes: (n: number) => void, signal?: AbortSignal) => Promise<Uint8Array>;

/**
 * The whole import, independent of where the bytes come from (worker: fetch; tests: memory).
 * 1. download every file of the variant plus KANJIDIC (phase 'download', bytes) — on failure the
 *    installed dictionary is left untouched;
 * 2. clear the database, then decompress and write one file at a time (phase 'import', records);
 * 3. write meta last. On failure or abort the partial data is cleared.
 */
export async function runImport(opts: {
  db: DictDB;
  manifest: DictManifest;
  variant: DictVariant;
  fetchFile: FetchFile;
  onProgress?: (p: DictProgress) => void;
  signal?: AbortSignal;
  batchSize?: number;
}): Promise<InstalledStatus> {
  const { db, manifest, variant, fetchFile, onProgress, signal, batchSize } = opts;
  if (manifest.format !== SUPPORTED_FORMAT) throw new Error(`Unsupported dictionary format ${manifest.format}`);
  const v = manifest.variants[variant];
  if (!v) throw new Error(`Dictionary variant "${variant}" missing from manifest`);
  throwIfAborted(signal);

  // 1. download (compressed bytes stay in memory: ~1 MB common, ~9 MB full)
  const files = [{ name: manifest.kanji.file, bytes: manifest.kanji.bytes }, ...v.files];
  const totalBytes = files.reduce((a, f) => a + f.bytes, 0);
  let loadedBytes = 0;
  onProgress?.({ phase: 'download', loaded: 0, total: totalBytes });
  const blobs: (Uint8Array | null)[] = new Array(files.length).fill(null);
  let next = 0;
  const downloader = async () => {
    while (next < files.length) {
      const i = next++;
      throwIfAborted(signal);
      let got = 0;
      blobs[i] = await fetchFile(
        files[i].name,
        (n) => {
          // count at most the manifest size per file, in case the server re-encoded it
          const add = Math.max(0, Math.min(n, files[i].bytes - got));
          got += n;
          loadedBytes += add;
          onProgress?.({ phase: 'download', loaded: loadedBytes, total: totalBytes });
        },
        signal,
      );
      if (got < files[i].bytes) loadedBytes += files[i].bytes - got;
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, files.length) }, downloader));
  onProgress?.({ phase: 'download', loaded: totalBytes, total: totalBytes });

  // 2. import
  const totalRecords = manifest.kanji.count + v.entries;
  let done = 0;
  const report = (n: number) => {
    done += n;
    onProgress?.({ phase: 'import', loaded: Math.min(done, totalRecords), total: totalRecords });
  };
  throwIfAborted(signal);
  await clearDict(db);
  try {
    onProgress?.({ phase: 'import', loaded: 0, total: totalRecords });
    const chars = await parseGzJson<CompactKanji[]>(blobs[0]!);
    blobs[0] = null;
    const kanjiCount = await writeKanji(db, chars, { batchSize, signal, onBatch: report });
    let entryCount = 0;
    for (let i = 1; i < blobs.length; i++) {
      throwIfAborted(signal);
      const entries = await parseGzJson<CompactEntry[]>(blobs[i]!);
      blobs[i] = null; // let the compressed chunk go before writing
      entryCount += await writeEntries(db, entries, { batchSize, signal, onBatch: report });
    }
    throwIfAborted(signal);
    const status: InstalledStatus = {
      installed: true,
      variant,
      version: manifest.version,
      entryCount,
      kanjiCount,
      installedAt: Date.now(),
    };
    await writeMeta(db, status, manifest.tags);
    return status;
  } catch (e) {
    try {
      await clearDict(db);
    } catch {
      // best effort; the status record is already gone
    }
    throw e;
  }
}
