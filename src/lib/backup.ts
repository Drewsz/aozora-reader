// OWNER: shell agent. Library backup: export the list of works (links, positions, corrections)
// as a small JSON file, and re-import it by re-fetching and re-processing each work.
import type { Work } from '../types';
import { getCorrections, getWork, libraryDb, listWorks, setCorrections } from './storage';
import { ImportError, importWork, isAbortError, type ImportStage } from './importWork';

export type BackupWork = {
  sourceUrl: string;
  title: string;
  author: string;
  position: Work['position'];
  progress: number;
  addedAt: number;
  /** Not required by readers of the format; restores library order when present. */
  openedAt?: number;
  /** Last time the reading position moved; restores "Continue reading" when present. */
  readAt?: number;
  corrections: Record<string, string>;
};

export type BackupFile = {
  app: 'aozora-reader';
  version: 1;
  exportedAt: string; // ISO 8601
  works: BackupWork[];
};

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

/** Snapshot of the library in backup form, most recently opened first. */
export async function buildBackup(): Promise<BackupFile> {
  const works = await listWorks();
  const out: BackupWork[] = [];
  for (const w of works) {
    out.push({
      sourceUrl: w.sourceUrl,
      title: w.title,
      author: w.author,
      position: w.position,
      progress: w.progress,
      addedAt: w.addedAt,
      openedAt: w.openedAt,
      ...(w.readAt !== undefined && { readAt: w.readAt }),
      corrections: await getCorrections(w.id),
    });
  }
  return { app: 'aozora-reader', version: 1, exportedAt: new Date().toISOString(), works: out };
}

export function backupFileName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `aozora-reader-library-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export type ExportResult = { method: 'download' | 'share' | 'cancelled'; filename: string; count: number };

/**
 * Export the library as a JSON file. Uses a download link; on iOS (where a download from a
 * home-screen web app is awkward) prefers the share sheet with a File, so it can be saved to Files.
 */
export async function exportLibrary(): Promise<ExportResult> {
  const backup = await buildBackup();
  const json = JSON.stringify(backup, null, 2);
  const filename = backupFileName();
  const count = backup.works.length;

  if (isIOS() && typeof File !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([json], filename, { type: 'application/json' });
    const shareable = !navigator.canShare || navigator.canShare({ files: [file] });
    if (shareable) {
      try {
        await navigator.share({ files: [file], title: 'Aozora Reader library' });
        return { method: 'share', filename, count };
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return { method: 'cancelled', filename, count };
        // NotAllowedError etc.: fall back to a download link.
      }
    }
  }
  downloadBlob(new Blob([json], { type: 'application/json' }), filename);
  return { method: 'download', filename, count };
}

async function readText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

function isPosition(p: unknown): p is Work['position'] {
  return (
    typeof p === 'object' &&
    p !== null &&
    typeof (p as Work['position']).block === 'number' &&
    typeof (p as Work['position']).offset === 'number'
  );
}

/** Validate and normalise a backup file's text. Throws BackupError with a user-facing message. */
export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('This file isn’t a library backup (it is not valid JSON).');
  }
  const d = data as Partial<BackupFile> | null;
  if (!d || typeof d !== 'object' || d.app !== 'aozora-reader' || !Array.isArray(d.works)) {
    throw new BackupError('This file isn’t an Aozora Reader library backup.');
  }
  if (d.version !== 1) {
    throw new BackupError(`This backup was made by a newer version of the app (format ${String(d.version)}).`);
  }
  const works: BackupWork[] = [];
  for (const raw of d.works as unknown[]) {
    const w = raw as Partial<BackupWork> | null;
    if (!w || typeof w.sourceUrl !== 'string' || !w.sourceUrl) continue;
    const corrections: Record<string, string> = {};
    if (w.corrections && typeof w.corrections === 'object') {
      for (const [k, v] of Object.entries(w.corrections)) if (typeof v === 'string') corrections[k] = v;
    }
    works.push({
      sourceUrl: w.sourceUrl,
      title: typeof w.title === 'string' ? w.title : '',
      author: typeof w.author === 'string' ? w.author : '',
      position: isPosition(w.position) ? { block: w.position.block, offset: w.position.offset } : { block: 0, offset: 0 },
      progress: typeof w.progress === 'number' && isFinite(w.progress) ? Math.min(1, Math.max(0, w.progress)) : 0,
      addedAt: typeof w.addedAt === 'number' ? w.addedAt : Date.now(),
      openedAt: typeof w.openedAt === 'number' ? w.openedAt : undefined,
      readAt: typeof w.readAt === 'number' ? w.readAt : undefined,
      corrections,
    });
  }
  return { app: 'aozora-reader', version: 1, exportedAt: String(d.exportedAt ?? ''), works };
}

export type LibraryImportProgress = {
  index: number; // 0-based index of the work being processed
  total: number;
  title: string;
  stage?: ImportStage;
};

export type LibraryImportSummary = {
  total: number;
  imported: string[]; // titles
  skipped: string[]; // titles already in the library
  failed: { title: string; sourceUrl: string; message: string }[];
  cancelled: boolean;
};

/** Restore reading state for a freshly re-imported work. */
async function restoreState(id: string, w: BackupWork) {
  const db = await libraryDb();
  const tx = db.transaction('works', 'readwrite');
  const cur = await tx.store.get(id);
  if (cur) {
    const position =
      w.position.block < cur.blockCount ? w.position : { block: Math.max(0, cur.blockCount - 1), offset: 0 };
    await tx.store.put({
      ...cur,
      position,
      progress: w.progress,
      addedAt: w.addedAt,
      openedAt: w.openedAt ?? w.addedAt,
      readAt: w.readAt,
    });
  }
  await tx.done;
  if (Object.keys(w.corrections).length) await setCorrections(id, w.corrections);
}

/**
 * Re-import every work of a backup that isn't in the library yet (sequentially), then restore its
 * position, progress, dates and reading corrections. Works already present are left untouched.
 * Per-work failures are collected and the import continues.
 */
export async function importLibrary(
  file: Blob,
  opts: {
    onProgress?: (p: LibraryImportProgress) => void;
    signal?: AbortSignal;
    proxyBase?: string;
  } = {},
): Promise<LibraryImportSummary> {
  const backup = parseBackup(await readText(file));
  const total = backup.works.length;
  const summary: LibraryImportSummary = { total, imported: [], skipped: [], failed: [], cancelled: false };

  for (let i = 0; i < total; i++) {
    const w = backup.works[i];
    const title = w.title || w.sourceUrl;
    if (opts.signal?.aborted) {
      summary.cancelled = true;
      break;
    }
    opts.onProgress?.({ index: i, total, title });
    try {
      const res = await importWork(w.sourceUrl, {
        proxyBase: opts.proxyBase,
        signal: opts.signal,
        onProgress: (stage) => opts.onProgress?.({ index: i, total, title, stage }),
      });
      if (res.existed) {
        summary.skipped.push(title);
        continue;
      }
      await restoreState(res.id, w);
      summary.imported.push((await getWork(res.id))?.title || title);
    } catch (err) {
      if (isAbortError(err) || opts.signal?.aborted) {
        summary.cancelled = true;
        break;
      }
      const message = err instanceof ImportError || err instanceof Error ? err.message : String(err);
      summary.failed.push({ title, sourceUrl: w.sourceUrl, message });
    }
  }
  return summary;
}
