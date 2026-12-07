import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AozoraLink, ParsedWork } from '../types';

vi.mock('./aozora/url', () => ({
  parseAozoraUrl: vi.fn((input: string) => {
    const m = input.trim().match(/^https?:\/\/(?:www\.)?aozora\.gr\.jp\/cards\/(\d+)\/files\/([\w-]+\.html)$/);
    if (m) {
      const link: AozoraLink = {
        id: `${m[1]}/${m[2].replace(/\.html$/, '')}`,
        authorId: m[1],
        fileName: m[2],
        sourceUrl: `https://www.aozora.gr.jp/cards/${m[1]}/files/${m[2]}`,
      };
      return { ok: true, link };
    }
    if (/\/card\d+\.html$/.test(input)) return { ok: false, reason: 'card-page', message: 'CARD PAGE MSG' };
    return { ok: false, reason: 'invalid', message: 'INVALID MSG' };
  }),
}));
vi.mock('./aozora/fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./aozora/fetch')>()),
  fetchWorkBytes: vi.fn(),
}));
vi.mock('./aozora/parse', () => ({ decodeAozora: vi.fn(), parseAozoraHtml: vi.fn() }));
vi.mock('./tokenize', () => ({ initTokenizer: vi.fn(), tokenizeBlocks: vi.fn() }));

import { fetchWorkBytes, FetchWorkError } from './aozora/fetch';
import { decodeAozora, parseAozoraHtml } from './aozora/parse';
import { initTokenizer, tokenizeBlocks } from './tokenize';
import { deleteWork, getBlocks, getWork } from './storage';
import { countChars, ImportError, importWork, type ImportStage } from './importWork';

const URL1 = 'https://www.aozora.gr.jp/cards/000879/files/127_15260.html';
const ID1 = '000879/127_15260';

const parsedFixture: ParsedWork = {
  title: '羅生門',
  author: '芥川龍之介',
  biblio: '底本：「芥川龍之介全集1」\n入力：j.utiyama',
  blocks: [
    { kind: 'heading', level: 1, segments: [{ text: '一' }] },
    { kind: 'p', indent: 1, segments: [{ text: '或日の暮方の事である。' }] },
    { kind: 'blank', segments: [] },
    { kind: 'p', segments: [{ text: '一人の' }, { text: '下人', ruby: 'げにん' }, { text: 'が　待っていた。' }] },
  ],
};

beforeEach(async () => {
  vi.clearAllMocks();
  await deleteWork(ID1);
  vi.mocked(fetchWorkBytes).mockImplementation(async (_link, opts) => {
    opts?.onProgress?.(50, 100);
    opts?.onProgress?.(100, 100);
    return new ArrayBuffer(100);
  });
  vi.mocked(decodeAozora).mockReturnValue('<html/>');
  vi.mocked(parseAozoraHtml).mockReturnValue(parsedFixture);
  vi.mocked(initTokenizer).mockResolvedValue(undefined);
  vi.mocked(tokenizeBlocks).mockImplementation(async (blocks, onProgress) => {
    onProgress?.(blocks.length, blocks.length);
    return blocks.map((b) => b.segments.map((s) => ({ s: s.text })));
  });
});

describe('importWork', () => {
  it('runs the pipeline, reports stages in order and saves work + blocks', async () => {
    const stages: ImportStage[] = [];
    const res = await importWork(`  ${URL1} `, { onProgress: (s) => stages.push(s) });
    expect(res).toEqual({ id: ID1, existed: false });

    const order = stages.map((s) => s.stage).filter((s, i, a) => a[i - 1] !== s);
    expect(order).toEqual(['check', 'fetch', 'parse', 'tokenize', 'save']);
    expect(stages).toContainEqual({ stage: 'fetch', loaded: 50, total: 100 });
    expect(stages).toContainEqual({ stage: 'tokenize', done: 4, total: 4 });

    const work = await getWork(ID1);
    expect(work).toMatchObject({
      id: ID1,
      sourceUrl: URL1,
      title: '羅生門',
      author: '芥川龍之介',
      biblio: parsedFixture.biblio,
      blockCount: 4,
      position: { block: 0, offset: 0 },
      progress: 0,
    });
    // 一 (1) + 或日の暮方の事である。 (11) + 一人の下人が待っていた。 (12, full-width space excluded)
    expect(work!.charCount).toBe(24);
    expect(work!.addedAt).toBe(work!.openedAt);
    expect(work!.translator).toBeUndefined();

    const blocks = await getBlocks(ID1);
    expect(blocks).toHaveLength(4);
    expect(blocks[0]).toEqual({ workId: ID1, index: 0, kind: 'heading', level: 1, tokens: [{ s: '一' }] });
    expect(blocks[1]).toMatchObject({ index: 1, kind: 'p', indent: 1 });
    expect(blocks[1]).not.toHaveProperty('level');
    expect(blocks[2]).toEqual({ workId: ID1, index: 2, kind: 'blank', tokens: [] });
    expect(blocks[3].tokens.map((t) => t.s)).toEqual(['一人の', '下人', 'が　待っていた。']);
  });

  it('passes the trimmed proxy base to the fetcher', async () => {
    await importWork(URL1, { proxyBase: ' https://proxy.example ' });
    expect(vi.mocked(fetchWorkBytes).mock.calls[0][1]).toMatchObject({ proxyBase: 'https://proxy.example' });
  });

  it('returns existed:true for a saved work without fetching', async () => {
    await importWork(URL1);
    vi.mocked(fetchWorkBytes).mockClear();
    const res = await importWork(URL1);
    expect(res).toEqual({ id: ID1, existed: true });
    expect(fetchWorkBytes).not.toHaveBeenCalled();
  });

  it('rejects card pages and invalid links with the parser message', async () => {
    await expect(importWork('https://www.aozora.gr.jp/cards/000879/card127.html')).rejects.toMatchObject({
      kind: 'card-page',
      message: 'CARD PAGE MSG',
    });
    await expect(importWork('hello')).rejects.toMatchObject({ kind: 'invalid', message: 'INVALID MSG' });
    expect(fetchWorkBytes).not.toHaveBeenCalled();
  });

  it.each([
    ['offline', /offline/i, false],
    ['not-found', /proxy in Settings/, true],
    ['network', /network error/, false],
    ['too-large', /too large/, false],
  ] as const)('maps FetchWorkError %s to a clear message', async (kind, re, suggestProxy) => {
    vi.mocked(fetchWorkBytes).mockRejectedValue(new FetchWorkError(kind, 'raw'));
    const err = await importWork(URL1).catch((e) => e);
    expect(err).toBeInstanceOf(ImportError);
    expect(err.kind).toBe(kind);
    expect(err.message).toMatch(re);
    expect(err.suggestProxy).toBe(suggestProxy);
    expect(await getWork(ID1)).toBeUndefined();
  });

  it('wraps parse and tokenizer failures', async () => {
    vi.mocked(parseAozoraHtml).mockImplementationOnce(() => {
      throw new Error('no main_text');
    });
    await expect(importWork(URL1)).rejects.toMatchObject({ kind: 'parse' });

    vi.mocked(tokenizeBlocks).mockRejectedValueOnce(new Error('worker died'));
    await expect(importWork(URL1)).rejects.toMatchObject({ kind: 'tokenizer', message: /worker died/ });
    expect(await getWork(ID1)).toBeUndefined();
  });

  it('stops with kind "aborted" when cancelled', async () => {
    const ctrl = new AbortController();
    vi.mocked(fetchWorkBytes).mockImplementation(async () => {
      ctrl.abort();
      throw new DOMException('aborted', 'AbortError');
    });
    await expect(importWork(URL1, { signal: ctrl.signal })).rejects.toMatchObject({ kind: 'aborted' });
    expect(tokenizeBlocks).not.toHaveBeenCalled();
  });

  it('keeps the translator when present', async () => {
    vi.mocked(parseAozoraHtml).mockReturnValue({ ...parsedFixture, translator: '森鴎外' });
    await importWork(URL1);
    expect((await getWork(ID1))!.translator).toBe('森鴎外');
  });
});

describe('countChars', () => {
  it('counts code points and skips whitespace and blank blocks', () => {
    expect(
      countChars([
        { kind: 'p', segments: [{ text: 'a b\n𠮷' }] },
        { kind: 'blank', segments: [{ text: 'xx' }] },
      ]),
    ).toBe(3);
  });
});
