// @vitest-environment node
// End-to-end: real kuromoji (IPADIC from node_modules) + buildTokens, and the dictionary loader
// (fetch + Cache Storage + gunzip) with stubbed fetch/caches.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Segment, Token } from '../types';
import { tokenizeSegments } from './furigana';
import { DICT_FILES, TOKENIZER_CACHE, type DictFileName } from './nlp/dictConfig';
import { gunzipIfNeeded, loadDictionaryBuffers } from './nlp/dictLoader';
import { createTokenizer, type KuromojiTokenizer } from './nlp/kuromoji';

const DICT_DIR = join(process.cwd(), 'node_modules/kuromoji/dict');
const gz = (name: string) => new Uint8Array(readFileSync(join(DICT_DIR, name)));

let tokenizer: KuromojiTokenizer;

beforeAll(async () => {
  const entries = await Promise.all(DICT_FILES.map(async (n) => [n, await gunzipIfNeeded(gz(n))] as const));
  tokenizer = createTokenizer(Object.fromEntries(entries) as Record<DictFileName, ArrayBuffer>);
});

function run(segments: Segment[]): Token[] {
  const tokens = tokenizeSegments(segments, (t) => tokenizer.tokenize(t));
  // Invariants: surfaces tile the block text; ruby runs tile each surface.
  expect(tokens.map((t) => t.s).join('')).toBe(segments.map((s) => s.text).join(''));
  for (const t of tokens) {
    if (t.ruby) expect(t.ruby.map(([x]) => x).join('')).toBe(t.s);
    if (t.r) expect(t.r).toMatch(/^[ぁ-ゟー]+$/);
  }
  return tokens;
}

const find = (tokens: Token[], s: string) => tokens.find((t) => t.s === s);

describe('buildTokens with kuromoji', () => {
  it('generates furigana for a plain modern sentence', () => {
    const tokens = run([{ text: '東京都に行った。お茶を食べる。' }]);
    expect(tokens.map((t) => t.s)).toEqual(['東京', '都', 'に', '行っ', 'た', '。', 'お茶', 'を', '食べる', '。']);
    expect(find(tokens, '行っ')).toEqual({ s: '行っ', b: '行く', r: 'いっ', pos: '動詞,自立', ruby: [['行', 'い'], ['っ', '']] });
    expect(find(tokens, 'お茶')?.ruby).toEqual([['お', ''], ['茶', 'ちゃ']]);
    expect(find(tokens, '食べる')?.ruby).toEqual([['食', 'た'], ['べる', '']]);
    expect(find(tokens, 'に')).toEqual({ s: 'に', pos: '助詞,格助詞' });
  });

  it('羅生門: source ruby wins (single token and merged tokens)', () => {
    const tokens = run([
      { text: '一人の' },
      { text: '下人', ruby: 'げにん' },
      { text: 'が、' },
      { text: '羅生門', ruby: 'らしょうもん' },
      { text: 'の下で雨やみを待っていた。' },
      { text: '檜皮色', ruby: 'ひわだいろ' }, // kuromoji: 檜 + 皮 + 色
      { text: 'の着物を着た' },
      { text: '市女笠', ruby: 'いちめがさ' }, // 市 + 女 + 笠
      { text: 'や' },
      { text: '揉烏帽子', ruby: 'もみえぼし' }, // 揉 (unknown) + 烏帽子
    ]);
    expect(find(tokens, '羅生門')).toEqual({
      s: '羅生門',
      r: 'らしょうもん',
      pos: '名詞,固有名詞',
      ruby: [['羅生門', 'らしょうもん']],
      fromSource: true,
    });
    expect(find(tokens, '下人')).toMatchObject({ r: 'げにん', fromSource: true });
    expect(find(tokens, '檜皮色')).toEqual({
      s: '檜皮色',
      r: 'ひわだいろ',
      pos: '名詞,一般',
      ruby: [['檜皮色', 'ひわだいろ']],
      fromSource: true,
    });
    expect(find(tokens, '市女笠')).toMatchObject({ r: 'いちめがさ', ruby: [['市女笠', 'いちめがさ']], fromSource: true });
    expect(find(tokens, '揉烏帽子')).toMatchObject({ r: 'もみえぼし', fromSource: true });
    expect(tokens.some((t) => t.s === '檜' || t.s === '皮' || t.s === '烏帽子')).toBe(false);
    // Generated readings elsewhere are not marked as source.
    expect(find(tokens, '雨')).toEqual({ s: '雨', r: 'あめ', pos: '名詞,一般', ruby: [['雨', 'あめ']] });
  });

  it('剥(は)げ: ruby shorter than the token, and a source reading that differs from IPADIC', () => {
    const tokens = run([
      { text: '丹塗', ruby: 'にぬり' },
      { text: 'の' },
      { text: '剥', ruby: 'は' },
      { text: 'げた、大きな円柱に、' },
      { text: '蟋蟀', ruby: 'きりぎりす' }, // IPADIC reads コオロギ
      { text: 'が一匹とまっている。' },
    ]);
    expect(find(tokens, '剥げ')).toEqual({
      s: '剥げ',
      b: '剥げる',
      r: 'はげ',
      pos: '動詞,自立',
      ruby: [['剥', 'は'], ['げ', '']],
      fromSource: true,
    });
    expect(find(tokens, '蟋蟀')).toMatchObject({ r: 'きりぎりす', ruby: [['蟋蟀', 'きりぎりす']], fromSource: true });
    expect(find(tokens, '円柱')).toMatchObject({ r: 'えんちゅう', ruby: [['円柱', 'えんちゅう']] });
    expect(find(tokens, '円柱')?.fromSource).toBeUndefined();
  });

  it('note (gaiji) segments are single tokens and split the text around them', () => {
    const tokens = run([
      { text: '彼は' },
      { text: '※', note: '「てへん＋丑」、第4水準2-12-93' },
      { text: 'を見た。' },
    ]);
    expect(tokens.map((t) => t.s)).toEqual(['彼', 'は', '※', 'を', '見', 'た', '。']);
    expect(tokens[2]).toEqual({ s: '※', pos: '記号,外字', note: '「てへん＋丑」、第4水準2-12-93' });
  });

  it('classical text (方丈記) with ゝ ゞ ゐ ゑ and old kanji does not crash', () => {
    const tokens = run([
      {
        text:
          'ゆく河の流れは絶えずして、しかももとの水にあらず。よどみに浮ぶうたかたは、かつ消えかつ結びて、' +
          '久しくとゞまりたる例なし。世中にある人と栖と、又かくのごとし。こゝろを國學にゐて、ゑひもせず。',
      },
    ]);
    expect(find(tokens, '河')).toMatchObject({ r: 'かわ', ruby: [['河', 'かわ']] });
    expect(find(tokens, 'ゞ')?.ruby).toBeUndefined();
    expect(find(tokens, 'ゝ')?.ruby).toBeUndefined();
    for (const t of tokens) if (!t.r) expect(t.ruby).toBeUndefined();
  });

  it('tokenises a long text quickly', () => {
    const para =
      '下人は七段ある石段の一番上の段に、洗いざらした紺の襖の尻を据えて、右の頬に出来た、大きな面皰を気にしながら、' +
      'ぼんやり、雨のふるのを眺めていた。作者はさっき、「下人が雨やみを待っていた」と書いた。';
    const text = para.repeat(Math.ceil(50000 / para.length));
    const t0 = performance.now();
    const tokens = run([{ text }]);
    const ms = performance.now() - t0;
    expect(tokens.length).toBeGreaterThan(10000);
    console.log(`tokenised ${text.length} chars into ${tokens.length} tokens in ${ms.toFixed(0)} ms`);
  });
});

/* ---------- Loader: fetch + Cache Storage + gunzip, with stubs ---------- */

class MemoryCache {
  store = new Map<string, Uint8Array>();
  async match(url: string) {
    const b = this.store.get(url);
    return b ? new Response(b.slice()) : undefined;
  }
  async put(url: string, res: Response) {
    this.store.set(url, new Uint8Array(await res.arrayBuffer()));
  }
  async delete(url: string) {
    return this.store.delete(url);
  }
}

function stubCaches() {
  const all = new Map<string, MemoryCache>();
  vi.stubGlobal('caches', {
    open: async (name: string) => {
      if (!all.has(name)) all.set(name, new MemoryCache());
      return all.get(name);
    },
    has: async (name: string) => all.has(name),
    delete: async (name: string) => all.delete(name),
  });
  return all;
}

const BASE = 'https://example.test/aozora-reader/kuromoji/';
const files = readdirSync(DICT_DIR).filter((n) => n.endsWith('.dat.gz'));
const manifest = {
  files: files.map((name) => ({ name, size: gz(name).byteLength })),
  total: files.reduce((n, name) => n + gz(name).byteLength, 0),
};

function stubFetch(opts: { decompressed?: boolean } = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      const name = url.slice(BASE.length);
      if (name === 'manifest.json') return new Response(JSON.stringify(manifest));
      if (!files.includes(name)) return new Response('not found', { status: 404 });
      // decompressed: a server that set Content-Encoding: gzip, so the browser already inflated it.
      const body = opts.decompressed ? new Uint8Array(await gunzipIfNeeded(gz(name))) : gz(name);
      return new Response(body);
    }),
  );
  return calls;
}

describe('loadDictionaryBuffers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('downloads with progress, stores in Cache Storage, then loads offline from the cache', async () => {
    const all = stubCaches();
    const calls = stubFetch();
    const progress: [number, number][] = [];
    const buffers = await loadDictionaryBuffers(BASE, (l, t) => progress.push([l, t]));
    expect(calls).toHaveLength(1 + DICT_FILES.length);
    expect(progress.at(-1)).toEqual([manifest.total, manifest.total]);
    expect(progress.every(([l, t]) => t === manifest.total && l <= t)).toBe(true);
    const cache = all.get(TOKENIZER_CACHE)!;
    expect(cache.store.size).toBe(DICT_FILES.length + 1); // files + manifest
    expect(cache.store.get(BASE + 'cc.dat.gz')?.byteLength).toBe(gz('cc.dat.gz').byteLength); // stored gzipped
    expect(createTokenizer(buffers).tokenize('食べる').map((t) => t.surface_form)).toEqual(['食べる']);

    // Second load: offline, everything from the cache.
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    const again = await loadDictionaryBuffers(BASE);
    expect(again['base.dat.gz'].byteLength).toBe(buffers['base.dat.gz'].byteLength);
  });

  it('accepts files that arrive already decompressed and works without Cache Storage', async () => {
    vi.stubGlobal('caches', undefined);
    stubFetch({ decompressed: true });
    const buffers = await loadDictionaryBuffers(BASE);
    expect(createTokenizer(buffers).tokenize('東京').map((t) => t.surface_form)).toEqual(['東京']);
  });

  it('fails clearly when a file is missing', async () => {
    stubCaches();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const name = url.slice(BASE.length);
        if (name === 'base.dat.gz') return new Response('<!doctype html><html></html>'); // SPA fallback page
        if (!files.includes(name)) return new Response('', { status: 404 });
        return new Response(gz(name));
      }),
    );
    await expect(loadDictionaryBuffers(BASE)).rejects.toThrow(/HTML/);
  });
});
