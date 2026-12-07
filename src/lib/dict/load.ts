// OWNER: dict agent. One-time JMdict + KANJIDIC import into IndexedDB ("aozora-dict"), via a Web Worker.
import type { DictStatus, DictVariant } from '../../types';

export type DictProgress = { phase: 'download' | 'import'; loaded: number; total?: number };

export async function importDictionary(
  variant: DictVariant,
  onProgress?: (p: DictProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  throw new Error('not implemented');
}

export async function dictStatus(): Promise<DictStatus> {
  throw new Error('not implemented');
}

export async function removeDictionary(): Promise<void> {
  throw new Error('not implemented');
}

/** Approximate download sizes in bytes, read from dict/manifest.json. */
export async function dictDownloadSizes(): Promise<Record<DictVariant, number> | null> {
  throw new Error('not implemented');
}
