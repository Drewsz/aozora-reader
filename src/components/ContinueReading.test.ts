import { describe, expect, it } from 'vitest';
import type { Block, Work } from '../types';
import { pickContinueWork, snippetFrom } from './ContinueReading';
import { formatAgo } from './format';

const work = (id: string, p: Partial<Work> = {}): Work => ({
  id,
  sourceUrl: `https://www.aozora.gr.jp/cards/000001/files/${id}.html`,
  title: id,
  author: 'a',
  addedAt: 0,
  openedAt: 0,
  charCount: 100,
  blockCount: 10,
  biblio: '',
  position: { block: 0, offset: 0 },
  progress: 0,
  ...p,
});

const block = (index: number, text: string, kind: Block['kind'] = 'p'): Block => ({
  workId: 'w',
  index,
  kind,
  tokens: text ? [{ s: text }] : [],
});

describe('pickContinueWork', () => {
  it('picks the most recently read unfinished work', () => {
    const w = pickContinueWork([
      work('a', { progress: 0.3, readAt: 100 }),
      work('b', { progress: 0.5, readAt: 300 }),
      work('c', { progress: 1, readAt: 500 }), // finished
      work('d', { progress: 0, openedAt: 900 }), // never read
    ]);
    expect(w?.id).toBe('b');
  });

  it('falls back to openedAt for works without readAt', () => {
    expect(pickContinueWork([work('a', { progress: 0.2, openedAt: 50 }), work('b', { progress: 0.2, openedAt: 80 })])?.id).toBe('b');
  });

  it('returns undefined when nothing is in progress', () => {
    expect(pickContinueWork([work('a'), work('b', { progress: 1 })])).toBeUndefined();
  });
});

describe('snippetFrom', () => {
  it('starts at the beginning of the sentence containing the offset', () => {
    const text = '一つ目の文。二つ目の文はここから始まる。三つ目。';
    const offset = text.indexOf('ここ') / text.length;
    expect(snippetFrom([block(0, text)], offset)).toBe('二つ目の文はここから始まる。三つ目。');
  });

  it('skips blanks, trims the indent, and continues into following blocks', () => {
    const s = snippetFrom([block(0, '', 'blank'), block(1, '　短い。'), block(2, '次の段落。')], 0);
    expect(s).toBe('短い。　次の段落。');
  });

  it('marks a cut with … when no sentence start is near', () => {
    const text = 'あ'.repeat(300);
    const s = snippetFrom([block(0, text)], 0.5);
    expect(s.startsWith('…')).toBe(true);
    expect(s.endsWith('…')).toBe(true);
  });

  it('returns empty for no text', () => {
    expect(snippetFrom([block(0, '', 'blank')], 0)).toBe('');
  });
});

describe('formatAgo', () => {
  const now = new Date(2026, 11, 7, 15, 0).getTime();
  it('formats recent times', () => {
    expect(formatAgo(now - 20_000, now)).toBe('just now');
    expect(formatAgo(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(formatAgo(now - 3 * 3600_000, now)).toBe('3 h ago');
    expect(formatAgo(new Date(2026, 11, 6, 22, 0).getTime(), now)).toBe('yesterday');
    expect(formatAgo(new Date(2026, 11, 3, 12, 0).getTime(), now)).toBe('4 days ago');
  });
});
