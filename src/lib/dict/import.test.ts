import 'fake-indexeddb/auto';
import { gzipSync, strToU8 } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDictDb, runImport } from './db';
import { decodeEntry, gunzip, kanjiChars, toHiragana, toStoredEntry, type CompactEntry } from './format';
import { dictStatus, removeDictionary } from './load';
import type { DictProgress } from './load';
import { COMMON, FULL, KANJI, fixtureFiles, installFixture, memoryFetch } from './testFixture';

const count = async () => (await openDictDb()).count('entries');

describe('format helpers', () => {
  it('converts katakana to hiragana and finds kanji', () => {
    expect(toHiragana('コーヒー')).toBe('こーひー');
    expect(toHiragana('ヴァイオリン')).toBe('ゔぁいおりん');
    expect(kanjiChars('図書館の図𠮷')).toEqual(['図', '書', '館', '𠮷']);
  });

  it('builds index keys from display and search-only forms', () => {
    const e = COMMON.find((x) => x[0] === 1000390)!;
    const s = toStoredEntry(e);
    expect(s.k).toEqual(['あっという間に', 'あっと言う間に', 'アッという間に']);
    expect(s.r).toEqual(['あっというまに']);
    expect(s.e.length).toBe(5);
    const c = toStoredEntry(COMMON.find((x) => x[0] === 1036810)!);
    expect(c.r).toEqual(['こーひー', 'こーひ']);
  });

  it('decodes a compact entry into the shared DictEntry shape', () => {
    const e: CompactEntry = [1, ['言葉', '詞'], ['ことば', ['けとば', 0]], [[['n'], ['word'], ['uk'], ['note']], [['n'], ['speech']]], 1];
    expect(decodeEntry(e)).toEqual({
      id: 1,
      kanji: ['言葉', '詞'],
      kana: ['ことば', 'けとば'],
      senses: [
        { pos: ['n'], gloss: ['word'], misc: ['uk'], info: ['note'] },
        { pos: ['n'], gloss: ['speech'] },
      ],
      common: true,
    });
  });

  it('gunzips, and passes through bytes that are not gzipped', async () => {
    const raw = strToU8('[1,2,3]');
    expect(new TextDecoder().decode(await gunzip(gzipSync(raw)))).toBe('[1,2,3]');
    expect(await gunzip(raw)).toBe(raw);
  });
});

describe('import', () => {
  beforeEach(async () => {
    await removeDictionary();
  });

  it('reads as not installed before any import', async () => {
    expect(await dictStatus()).toEqual({ installed: false });
  });

  it('imports a variant with progress, writing meta last', async () => {
    const { manifest, files } = fixtureFiles();
    const progress: DictProgress[] = [];
    const status = await runImport({
      db: await openDictDb(),
      manifest,
      variant: 'common',
      fetchFile: memoryFetch(files),
      onProgress: (p) => progress.push(p),
      batchSize: 4,
    });
    expect(status).toMatchObject({ installed: true, variant: 'common', version: 'test+1', entryCount: COMMON.length, kanjiCount: KANJI.length });
    expect(await dictStatus()).toEqual(status);
    expect(await count()).toBe(COMMON.length);
    const dl = progress.filter((p) => p.phase === 'download');
    const im = progress.filter((p) => p.phase === 'import');
    expect(dl.at(-1)).toEqual({ phase: 'download', loaded: manifest.variants.common.bytes + manifest.kanji.bytes, total: manifest.variants.common.bytes + manifest.kanji.bytes });
    expect(im.at(-1)).toEqual({ phase: 'import', loaded: COMMON.length + KANJI.length, total: COMMON.length + KANJI.length });
    expect(progress.findIndex((p) => p.phase === 'import')).toBeGreaterThan(progress.lastIndexOf(dl.at(-1)!));
    // loaded never goes backwards within a phase
    for (const ph of [dl, im]) for (let i = 1; i < ph.length; i++) expect(ph[i].loaded).toBeGreaterThanOrEqual(ph[i - 1].loaded);
    const db = await openDictDb();
    expect(await db.get('meta', 'tags')).toMatchObject({ uk: expect.any(String) });
    expect((await db.getAllFromIndex('entries', 'k', '行く')).map((e) => e.id)).toEqual([1578850]);
    expect((await db.getAllFromIndex('entries', 'r', 'する')).map((e) => e.id).sort()).toEqual([1157170, 1303050]);
    expect(await db.get('kanji', '鴨')).toEqual({ c: '鴨', on: ['オウ'], kun: ['かも'], meanings: ['wild duck'], strokes: 16, jlpt: 1 });
  });

  it('switching variants replaces the previous data', async () => {
    await installFixture('full');
    expect(await count()).toBe(FULL.length);
    expect((await dictStatus()) as { variant: string }).toMatchObject({ variant: 'full' });
    await installFixture('common');
    expect(await count()).toBe(COMMON.length);
    expect(await (await openDictDb()).get('entries', 2830000)).toBeUndefined();
    expect(await dictStatus()).toMatchObject({ installed: true, variant: 'common', entryCount: COMMON.length });
  });

  it('abort leaves nothing installed and no partial data', async () => {
    await installFixture('common');
    const { manifest, files } = fixtureFiles();
    const ac = new AbortController();
    const p = runImport({
      db: await openDictDb(),
      manifest,
      variant: 'full',
      fetchFile: memoryFetch(files),
      batchSize: 2,
      signal: ac.signal,
      onProgress: (pr) => {
        if (pr.phase === 'import' && pr.loaded > 10) ac.abort();
      },
    });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(await dictStatus()).toEqual({ installed: false });
    expect(await count()).toBe(0);
  });

  it('a failed download keeps the installed dictionary', async () => {
    await installFixture('common');
    const { manifest, files } = fixtureFiles();
    files.delete('jmdict-full-1.json.gz');
    await expect(
      runImport({ db: await openDictDb(), manifest, variant: 'full', fetchFile: memoryFetch(files) }),
    ).rejects.toThrow(/missing/);
    expect(await dictStatus()).toMatchObject({ installed: true, variant: 'common' });
    expect(await count()).toBe(COMMON.length);
  });

  it('removeDictionary deletes the database', async () => {
    await installFixture('common');
    await removeDictionary();
    expect(await dictStatus()).toEqual({ installed: false });
    expect(await count()).toBe(0);
  });
});
