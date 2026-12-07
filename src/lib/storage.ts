// Library storage: works and their processed blocks, in IndexedDB ("aozora-library").
// The dictionary lives in a separate database owned by src/lib/dict/.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Block, Work } from '../types';

interface LibraryDB extends DBSchema {
  works: { key: string; value: Work };
  blocks: { key: [string, number]; value: Block; indexes: { byWork: string } };
  /** Per-work reading corrections: key = workId, value = map of "surface|reading" overrides. */
  corrections: { key: string; value: { workId: string; items: Record<string, string> } };
}

let dbPromise: Promise<IDBPDatabase<LibraryDB>> | null = null;

export function libraryDb(): Promise<IDBPDatabase<LibraryDB>> {
  if (!dbPromise) {
    dbPromise = openDB<LibraryDB>('aozora-library', 1, {
      upgrade(db) {
        db.createObjectStore('works', { keyPath: 'id' });
        const blocks = db.createObjectStore('blocks', { keyPath: ['workId', 'index'] });
        blocks.createIndex('byWork', 'workId');
        db.createObjectStore('corrections', { keyPath: 'workId' });
      },
    });
  }
  return dbPromise;
}

/** All works, most recently opened first. */
export async function listWorks(): Promise<Work[]> {
  const db = await libraryDb();
  const all = await db.getAll('works');
  return all.sort((a, b) => b.openedAt - a.openedAt);
}

export async function getWork(id: string): Promise<Work | undefined> {
  return (await libraryDb()).get('works', id);
}

/** All blocks of a work, ordered by index. */
export async function getBlocks(workId: string): Promise<Block[]> {
  const db = await libraryDb();
  const range = IDBKeyRange.bound([workId, 0], [workId, Number.MAX_SAFE_INTEGER]);
  return db.getAll('blocks', range);
}

/** Blocks [from, from + count) of a work, ordered by index (cheap: no full-work load). */
export async function getBlockRange(workId: string, from: number, count: number): Promise<Block[]> {
  const db = await libraryDb();
  const range = IDBKeyRange.bound([workId, from], [workId, from + count - 1]);
  return db.getAll('blocks', range);
}

/** Save (or replace) a work and all its blocks in one transaction. */
export async function saveWork(work: Work, blocks: Block[]): Promise<void> {
  const db = await libraryDb();
  const tx = db.transaction(['works', 'blocks'], 'readwrite');
  const range = IDBKeyRange.bound([work.id, 0], [work.id, Number.MAX_SAFE_INTEGER]);
  await tx.objectStore('blocks').delete(range);
  for (const b of blocks) void tx.objectStore('blocks').put(b);
  void tx.objectStore('works').put(work);
  await tx.done;
}

export async function deleteWork(id: string): Promise<void> {
  const db = await libraryDb();
  const tx = db.transaction(['works', 'blocks', 'corrections'], 'readwrite');
  const range = IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);
  await tx.objectStore('blocks').delete(range);
  await tx.objectStore('works').delete(id);
  await tx.objectStore('corrections').delete(id);
  await tx.done;
}

export async function updatePosition(
  id: string,
  position: Work['position'],
  progress: number,
): Promise<void> {
  const db = await libraryDb();
  const tx = db.transaction('works', 'readwrite');
  const w = await tx.store.get(id);
  if (w) await tx.store.put({ ...w, position, progress, readAt: Date.now() });
  await tx.done;
}

export async function markOpened(id: string): Promise<void> {
  const db = await libraryDb();
  const tx = db.transaction('works', 'readwrite');
  const w = await tx.store.get(id);
  if (w) await tx.store.put({ ...w, openedAt: Date.now() });
  await tx.done;
}

export async function getCorrections(workId: string): Promise<Record<string, string>> {
  return (await (await libraryDb()).get('corrections', workId))?.items ?? {};
}

export async function setCorrections(workId: string, items: Record<string, string>): Promise<void> {
  await (await libraryDb()).put('corrections', { workId, items });
}

export type StorageReport = { usage?: number; quota?: number; persisted?: boolean };

export async function storageReport(): Promise<StorageReport> {
  const out: StorageReport = {};
  try {
    const est = await navigator.storage?.estimate?.();
    out.usage = est?.usage;
    out.quota = est?.quota;
    out.persisted = await navigator.storage?.persisted?.();
  } catch {
    /* not supported */
  }
  return out;
}

/** Ask the browser to keep our storage (call after a user action). */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
