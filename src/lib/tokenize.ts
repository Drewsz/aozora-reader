// OWNER: nlp agent. Main-thread client for the tokeniser Web Worker.
import type { ParsedBlock, Token } from '../types';
import {
  DICT_FILES,
  SW_RUNTIME_CACHE,
  TOKENIZER_CACHE,
  dictBaseUrl,
  readManifest,
  totalSize,
} from './nlp/dictConfig';
import type { WorkerRequest, WorkerResponse } from './nlp/protocol';

/** Characters of text sent to the worker per message (keeps progress smooth and messages small). */
const CHUNK_CHARS = 15000;

type Pending = {
  resolve: (msg: WorkerResponse) => void;
  reject: (err: Error) => void;
  onProgress?: (loaded: number, total: number) => void;
};

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
let initPromise: Promise<void> | null = null;
const initListeners = new Set<(loaded: number, total: number) => void>();

function failAll(err: Error) {
  for (const p of pending.values()) p.reject(err);
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./tokenize.worker.ts', import.meta.url), { type: 'module', name: 'tokenizer' });
  w.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data;
    const p = pending.get(msg.id);
    if (!p) return;
    if (msg.type === 'progress') {
      p.onProgress?.(msg.loaded, msg.total);
      return;
    }
    pending.delete(msg.id);
    if (msg.type === 'error') p.reject(new Error(msg.message));
    else p.resolve(msg);
  };
  w.onerror = (e: ErrorEvent) => {
    e.preventDefault();
    disposeTokenizer(new Error(`Tokenizer worker failed: ${e.message || 'could not load'}`));
  };
  w.onmessageerror = () => {
    disposeTokenizer(new Error('Tokenizer worker message could not be read'));
  };
  worker = w;
  return w;
}

type RequestBody = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, 'id'> : never) : never;

function request(body: RequestBody, onProgress?: Pending['onProgress']): Promise<WorkerResponse> {
  const w = getWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    w.postMessage({ ...body, id } as WorkerRequest);
  });
}

/** Load (download + cache on first use) the tokeniser dictionary in the worker. */
export async function initTokenizer(onProgress?: (loaded: number, total: number) => void): Promise<void> {
  if (onProgress) initListeners.add(onProgress);
  if (!initPromise) {
    const p = request({ type: 'init', baseUrl: dictBaseUrl() }, (loaded, total) => {
      for (const l of initListeners) l(loaded, total);
    }).then(
      () => {
        initListeners.clear();
      },
      (err: unknown) => {
        initListeners.clear();
        if (initPromise === p) initPromise = null; // allow a retry
        throw err;
      },
    );
    initPromise = p;
  }
  try {
    await initPromise;
  } finally {
    if (onProgress) initListeners.delete(onProgress);
  }
}

/** True if tokeniser dictionary files are already in Cache Storage (no network needed). */
export async function tokenizerCached(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    if (!(await caches.has(TOKENIZER_CACHE))) return false;
    const cache = await caches.open(TOKENIZER_CACHE);
    const base = dictBaseUrl();
    for (const name of DICT_FILES) {
      if (!(await cache.match(base + name))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Total download size in bytes of the tokeniser dictionary files. */
export async function tokenizerDownloadSize(): Promise<number> {
  let cache: Cache | null = null;
  try {
    if (typeof caches !== 'undefined' && (await caches.has(TOKENIZER_CACHE))) cache = await caches.open(TOKENIZER_CACHE);
  } catch {
    cache = null;
  }
  // Don't create the cache just to ask for the size: read the manifest from the network if not cached.
  return totalSize(await readManifest(dictBaseUrl(), cache));
}

export async function removeTokenizerCache(): Promise<void> {
  disposeTokenizer();
  if (typeof caches === 'undefined') return;
  await Promise.all([caches.delete(TOKENIZER_CACHE), caches.delete(SW_RUNTIME_CACHE)]);
}

/**
 * Stop the worker and free the in-memory dictionary (~100 MB once loaded). The next call to
 * initTokenizer / tokenizeBlocks starts a new worker (from Cache Storage, so no download).
 */
export function disposeTokenizer(reason: Error = new Error('Tokenizer stopped')): void {
  worker?.terminate();
  worker = null;
  initPromise = null;
  initListeners.clear();
  failAll(reason);
}

/**
 * Tokenise every block (in chunks, in the worker), returning Token[] per block, same order.
 * onProgress(done, total) counts characters of block text; the last call has done === total.
 * Initialises the tokeniser first if needed (without download progress: call initTokenizer for that).
 */
export async function tokenizeBlocks(
  blocks: ParsedBlock[],
  onProgress?: (done: number, total: number) => void,
): Promise<Token[][]> {
  const lengths = blocks.map((b) => b.segments.reduce((n, s) => n + s.text.length, 0));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (blocks.length === 0) {
    onProgress?.(0, 0);
    return [];
  }
  await initTokenizer();
  onProgress?.(0, total);

  const out: Token[][] = [];
  let done = 0;
  let i = 0;
  while (i < blocks.length) {
    const start = i;
    let chars = 0;
    while (i < blocks.length && (i === start || chars + lengths[i] <= CHUNK_CHARS)) chars += lengths[i++];
    const res = await request({ type: 'tokenize', blocks: blocks.slice(start, i).map((b) => b.segments) });
    if (res.type !== 'result') throw new Error('Unexpected tokenizer response');
    for (const t of res.tokens) out.push(t);
    done += chars;
    onProgress?.(done, total);
  }
  return out;
}
