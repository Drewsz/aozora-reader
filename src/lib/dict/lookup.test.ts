import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Token } from '../../types';
import { removeDictionary } from './load';
import { deriveBaseReadings, dictTagLabels, lookup, lookupKanji } from './lookup';
import { installFixture } from './testFixture';

const one = (t: Token) => lookup([t], 0);
const kanjiOf = (r: { kanji: { c: string }[] }) => r.kanji.map((k) => k.c).join('');

describe('deriveBaseReadings', () => {
  it('derives the dictionary-form reading from the surface reading', () => {
    expect(deriveBaseReadings('行った', 'いった', '行く')).toEqual(['いく']);
    expect(deriveBaseReadings('行っ', 'いっ', '行く')).toEqual(['いく']);
    expect(deriveBaseReadings('食べた', 'たべた', '食べる')).toEqual(['たべる']);
    expect(deriveBaseReadings('高かっ', 'たかかっ', '高い')).toEqual(['たかい']);
    expect(deriveBaseReadings('来', 'き', '来る')).toEqual(['くる', 'きる']);
    expect(deriveBaseReadings('図書館', 'としょかん', '図書館')).toEqual(['としょかん']);
    expect(deriveBaseReadings('した', undefined, 'する')).toEqual(['する']);
    expect(deriveBaseReadings('聞こえ', undefined, '聞こえる')).toEqual([]);
  });
});

describe('lookup without a dictionary', () => {
  it("resolves quickly with method 'none'", async () => {
    await removeDictionary();
    const t0 = performance.now();
    const r = await one({ s: '行っ', b: '行く', r: 'いっ', pos: '動詞,自立' });
    expect(r).toMatchObject({ method: 'none', entries: [], kanji: [], consumed: 1, surface: '行っ', base: '行く', reading: 'いっ' });
    expect(performance.now() - t0).toBeLessThan(500);
    expect(await lookupKanji('行')).toEqual([]);
    expect(await dictTagLabels()).toEqual({});
  });
});

describe('lookup chain', () => {
  beforeAll(async () => {
    await removeDictionary();
    await installFixture('common');
  });

  it('行った → 行く via base form + reading', async () => {
    const r = await one({ s: '行った', b: '行く', r: 'いった', pos: '動詞,自立' });
    expect(r.method).toBe('base+reading');
    expect(r).toMatchObject({ surface: '行った', base: '行く', reading: 'いった', matched: '行く', consumed: 1 });
    expect(r.entries[0]).toMatchObject({ id: 1578850, kanji: ['行く', '往く'], kana: ['いく', 'ゆく'], common: true });
    expect(kanjiOf(r)).toBe('行');
    // kuromoji's actual split: 行っ + た
    const r2 = await lookup([{ s: '行っ', b: '行く', r: 'いっ', pos: '動詞,自立' }, { s: 'た', pos: '助動詞,*' }], 0);
    expect(r2).toMatchObject({ method: 'base+reading', matched: '行く', consumed: 1 });
  });

  it('食べた → 食べる', async () => {
    const r = await lookup(
      [
        { s: '食べ', b: '食べる', r: 'たべ', pos: '動詞,自立' },
        { s: 'た', pos: '助動詞,*' },
      ],
      0,
    );
    expect(r).toMatchObject({ method: 'base+reading', base: '食べる', matched: '食べる', consumed: 1 });
    expect(r.entries[0].senses[0].gloss).toContain('to eat');
    expect(kanjiOf(r)).toBe('食');
  });

  it('ranks the entry whose reading matches first (来 き → くる; 来る きたる → きたる)', async () => {
    const a = await one({ s: '来', b: '来る', r: 'き', pos: '動詞,自立' });
    expect(a.method).toBe('base+reading');
    expect(a.entries.map((e) => e.kana[0])).toEqual(['くる', 'きたる']);
    const b = await one({ s: '来る', r: 'きたる', pos: '連体詞,*' });
    expect(b.entries[0].kana[0]).toBe('きたる');
  });

  it('finds a compound the tokeniser split (図書 + 館 → 図書館)', async () => {
    const tokens: Token[] = [
      { s: '図書', r: 'としょ', pos: '名詞,一般' },
      { s: '館', r: 'かん', pos: '名詞,接尾' },
      { s: 'で', pos: '助詞,格助詞' },
      { s: '本', r: 'ほん', pos: '名詞,一般' },
    ];
    const r = await lookup(tokens, 0);
    expect(r).toMatchObject({ method: 'longest', matched: '図書館', consumed: 2, surface: '図書' });
    expect(r.entries[0].kanji[0]).toBe('図書館');
    expect(kanjiOf(r)).toBe('図書館');
  });

  it('does not glue a following particle onto the word (今日 + は ≠ 今日は)', async () => {
    const r = await lookup(
      [
        { s: '今日', r: 'きょう', pos: '名詞,副詞可能' },
        { s: 'は', pos: '助詞,係助詞' },
        { s: '雨', r: 'あめ', pos: '名詞,一般' },
      ],
      0,
    );
    expect(r).toMatchObject({ method: 'base+reading', matched: '今日', consumed: 1 });
    expect(r.entries[0].senses[0].gloss[0]).toBe('today');
  });

  it('falls back to the surface form when the base form is unknown', async () => {
    const r = await one({ s: '有難う', b: '有難い', r: 'ありがとう', pos: '形容詞,自立' });
    expect(r).toMatchObject({ method: 'surface', matched: '有難う', base: '有難い', consumed: 1 });
    expect(r.entries[0].id).toBe(1202230);
  });

  it('kana-only words search the kana index and prefer kana-usual entries', async () => {
    const r = await one({ s: 'する', pos: '動詞,自立' });
    expect(r.method).toBe('base+reading');
    expect(r.reading).toBe('する');
    expect(r.base).toBeUndefined();
    expect(r.entries.map((e) => e.id)).toEqual([1157170, 1303050]);
    expect(r.kanji).toEqual([]);
    const k = await one({ s: 'コーヒー', pos: '名詞,一般' });
    expect(k).toMatchObject({ method: 'base+reading', reading: 'コーヒー' });
    expect(k.entries[0].kana[0]).toBe('コーヒー');
    // a word normally written in kanji, written in kana
    const t = await one({ s: 'としょかん', pos: '名詞,一般' });
    expect(t.entries[0].kanji[0]).toBe('図書館');
  });

  it('finds search-only spellings', async () => {
    const r = await one({ s: 'アッという間に', r: 'あっというまに', pos: '副詞,一般' });
    expect(r.entries[0].id).toBe(1000390);
    expect(r.entries[0].kanji).toEqual(['あっという間に', 'あっと言う間に']);
  });

  it('longest prefix inside an unknown token (図書館員 → 図書館)', async () => {
    const r = await lookup(
      [
        { s: '図書館員', r: 'としょかんいん', pos: '名詞,一般' },
        { s: 'が', pos: '助詞,格助詞' },
      ],
      0,
    );
    expect(r).toMatchObject({ method: 'longest', matched: '図書館', consumed: 1 });
    expect(kanjiOf(r)).toBe('図書館'); // kanji of the tapped surface; 員 is not in the fixture KANJIDIC
  });

  it("falls back to KANJIDIC when nothing matches (no single-kanji prefix like 鴨)", async () => {
    const r = await one({ s: '鴨長明', r: 'かものちょうめい', pos: '名詞,固有名詞' });
    expect(r.method).toBe('kanji');
    expect(r.entries).toEqual([]);
    expect(r.consumed).toBe(1);
    expect(kanjiOf(r)).toBe('鴨長明');
    expect(r.kanji[0]).toEqual({ c: '鴨', on: ['オウ'], kun: ['かも'], meanings: ['wild duck'], strokes: 16, jlpt: 1 });
  });

  it("returns 'none' for gaiji notes, punctuation and unknown kana", async () => {
    expect((await one({ s: '※', note: '「てへん＋丑」、第4水準2-12-93' })).method).toBe('none');
    expect((await one({ s: '。', pos: '記号,句点' })).method).toBe('none');
    const r = await one({ s: 'ほにゃ', pos: '名詞,一般' });
    expect(r).toMatchObject({ method: 'none', entries: [], kanji: [] });
  });

  it('lookupKanji returns KANJIDIC info in order, skipping unknown characters', async () => {
    expect((await lookupKanji('図書館x鴨員図')).map((k) => k.c)).toEqual(['図', '書', '館', '鴨']);
  });

  it('exposes JMdict tag labels', async () => {
    expect((await dictTagLabels())['v5k-s']).toMatch(/Godan/);
  });

  it('is fast once the database is open', async () => {
    const tokens: Token[] = [{ s: '行っ', b: '行く', r: 'いっ', pos: '動詞,自立' }, { s: 'た', pos: '助動詞,*' }];
    await lookup(tokens, 0);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) await lookup(tokens, 0);
    const per = (performance.now() - t0) / 20;
    expect(per).toBeLessThan(50); // fake-indexeddb is far slower than the real thing
  });
});
