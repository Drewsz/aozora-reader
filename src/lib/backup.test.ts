import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AozoraLink } from '../types';

vi.mock('./aozora/url', () => ({
  parseAozoraUrl: vi.fn((input: string) => {
    const m = input.trim().match(/^https:\/\/www\.aozora\.gr\.jp\/cards\/(\d+)\/files\/([\w-]+)\.html$/);
    if (!m) return { ok: false, reason: 'invalid', message: 'Not an Aozora link.' };
    const link: AozoraLink = {
      id: `${m[1]}/${m[2]}`,
      authorId: m[1],
      fileName: `${m[2]}.html`,
      sourceUrl: input.trim(),
    };
    return { ok: true, link };
  }),
}));
vi.mock('./aozora/fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./aozora/fetch')>()),
  fetchWorkBytes: vi.fn(async (link: AozoraLink) => new TextEncoder().encode(link.id).buffer),
}));
vi.mock('./aozora/parse', () => ({
  decodeAozora: vi.fn((b: ArrayBuffer) => new TextDecoder().decode(b)),
  parseAozoraHtml: vi.fn((id: string) => ({
    title: `Title ${id}`,
    author: 'Author',
    biblio: '',
    blocks: Array.from({ length: 10 }, () => ({ kind: 'p', segments: [{ text: '本文' }] })),
  })),
}));
vi.mock('./tokenize', () => ({
  initTokenizer: vi.fn(async () => {}),
  tokenizeBlocks: vi.fn(async (blocks: { segments: { text: string }[] }[]) =>
    blocks.map((b) => b.segments.map((s) => ({ s: s.text }))),
  ),
}));

import { FetchWorkError, fetchWorkBytes } from './aozora/fetch';
import { deleteWork, getCorrections, getWork, listWorks, setCorrections, updatePosition } from './storage';
import { importWork } from './importWork';
import { backupFileName, BackupError, buildBackup, importLibrary, parseBackup } from './backup';

const A = 'https://www.aozora.gr.jp/cards/000879/files/127_15260.html';
const B = 'https://www.aozora.gr.jp/cards/000196/files/975_15935.html';
const C = 'https://www.aozora.gr.jp/cards/000035/files/1567_14913.html';

async function clearLibrary() {
  for (const w of await listWorks()) await deleteWork(w.id);
}

const asFile = (data: unknown) => new Blob([JSON.stringify(data)], { type: 'application/json' });

beforeEach(async () => {
  await clearLibrary();
  vi.mocked(fetchWorkBytes).mockClear();
});

describe('backup round trip', () => {
  it('exports the documented shape and restores it into an empty library', async () => {
    await importWork(A);
    await importWork(B);
    await updatePosition('000879/127_15260', { block: 7, offset: 0.25 }, 0.72);
    await setCorrections('000879/127_15260', { '下人|げにん': 'しもびと' });

    const backup = await buildBackup();
    expect(backup).toMatchObject({ app: 'aozora-reader', version: 1, works: expect.any(Array) });
    expect(new Date(backup.exportedAt).toString()).not.toBe('Invalid Date');
    expect(backup.works).toHaveLength(2);
    const a = backup.works.find((w) => w.sourceUrl === A)!;
    expect(Object.keys(a).sort()).toEqual(
      ['addedAt', 'author', 'corrections', 'openedAt', 'position', 'progress', 'readAt', 'sourceUrl', 'title'].sort(),
    );
    expect(a).toMatchObject({
      title: 'Title 000879/127_15260',
      author: 'Author',
      position: { block: 7, offset: 0.25 },
      progress: 0.72,
      corrections: { '下人|げにん': 'しもびと' },
    });
    const originalAddedAt = a.addedAt;
    expect(typeof a.readAt).toBe('number');
    const originalReadAt = a.readAt;

    // Simulate a reinstall.
    const text = JSON.stringify(backup);
    await clearLibrary();
    expect(await listWorks()).toHaveLength(0);

    const progress: number[] = [];
    const summary = await importLibrary(new Blob([text]), { onProgress: (p) => progress.push(p.index) });
    expect(summary).toMatchObject({ total: 2, skipped: [], failed: [], cancelled: false });
    expect(summary.imported).toHaveLength(2);
    expect(new Set(progress)).toEqual(new Set([0, 1]));

    const restored = await getWork('000879/127_15260');
    expect(restored).toMatchObject({
      position: { block: 7, offset: 0.25 },
      progress: 0.72,
      addedAt: originalAddedAt,
      readAt: originalReadAt,
      blockCount: 10,
    });
    expect(await getCorrections('000879/127_15260')).toEqual({ '下人|げにん': 'しもびと' });
    expect(await getWork('000196/975_15935')).toBeDefined();
  });

  it('skips works already present and leaves them untouched', async () => {
    await importWork(A);
    await updatePosition('000879/127_15260', { block: 3, offset: 0 }, 0.3);
    vi.mocked(fetchWorkBytes).mockClear();

    const summary = await importLibrary(
      asFile({
        app: 'aozora-reader',
        version: 1,
        exportedAt: new Date().toISOString(),
        works: [{ sourceUrl: A, title: 'A', author: '', position: { block: 9, offset: 0 }, progress: 0.9, addedAt: 1, corrections: {} }],
      }),
    );
    expect(summary.skipped).toEqual(['A']);
    expect(summary.imported).toEqual([]);
    expect(fetchWorkBytes).not.toHaveBeenCalled();
    expect((await getWork('000879/127_15260'))!.progress).toBe(0.3);
  });

  it('collects per-work errors and continues', async () => {
    vi.mocked(fetchWorkBytes).mockImplementationOnce(async () => {
      throw new FetchWorkError('not-found', '404');
    });
    const summary = await importLibrary(
      asFile({
        app: 'aozora-reader',
        version: 1,
        exportedAt: '',
        works: [
          { sourceUrl: C, title: 'Missing', author: '', position: { block: 0, offset: 0 }, progress: 0, addedAt: 1, corrections: {} },
          { sourceUrl: 'https://example.com/x', title: 'Bad', author: '', position: { block: 0, offset: 0 }, progress: 0, addedAt: 1, corrections: {} },
          { sourceUrl: B, title: 'Good', author: '', position: { block: 2, offset: 0.5 }, progress: 0.2, addedAt: 1, corrections: {} },
        ],
      }),
    );
    expect(summary.failed.map((f) => f.title)).toEqual(['Missing', 'Bad']);
    expect(summary.failed[0].message).toMatch(/mirror/);
    expect(summary.imported).toEqual(['Title 000196/975_15935']);
    expect((await getWork('000196/975_15935'))!.position).toEqual({ block: 2, offset: 0.5 });
  });

  it('stops when cancelled', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const summary = await importLibrary(
      asFile({ app: 'aozora-reader', version: 1, exportedAt: '', works: [{ sourceUrl: A }] }),
      { signal: ctrl.signal },
    );
    expect(summary.cancelled).toBe(true);
    expect(await listWorks()).toHaveLength(0);
  });
});

describe('parseBackup', () => {
  it('rejects foreign files', () => {
    expect(() => parseBackup('not json')).toThrow(BackupError);
    expect(() => parseBackup('{"app":"other","works":[]}')).toThrow(/isn’t an Aozora Reader/);
    expect(() => parseBackup('{"app":"aozora-reader","version":2,"works":[]}')).toThrow(/newer version/);
  });

  it('normalises missing fields', () => {
    const b = parseBackup(JSON.stringify({ app: 'aozora-reader', version: 1, works: [{ sourceUrl: A, progress: 3 }, { title: 'no url' }] }));
    expect(b.works).toHaveLength(1);
    expect(b.works[0]).toMatchObject({ sourceUrl: A, position: { block: 0, offset: 0 }, progress: 1, corrections: {} });
  });

  it('names the file by date', () => {
    expect(backupFileName(new Date(2026, 11, 7))).toBe('aozora-reader-library-2026-12-07.json');
  });
});
