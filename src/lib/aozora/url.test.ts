import { describe, expect, it } from 'vitest';
import { MIRROR_BASE, mirrorUrl, parseAozoraUrl, proxyUrl } from './url';

const HOJOKI = 'https://www.aozora.gr.jp/cards/000196/files/975_15935.html';

function ok(input: string) {
  const r = parseAozoraUrl(input);
  if (!r.ok) throw new Error(`expected ok for ${input}: ${r.message}`);
  return r.link;
}

describe('parseAozoraUrl', () => {
  it('accepts a canonical work link', () => {
    expect(ok(HOJOKI)).toEqual({
      id: '000196/975_15935',
      authorId: '000196',
      fileName: '975_15935.html',
      sourceUrl: HOJOKI,
    });
  });

  it.each([
    'http://www.aozora.gr.jp/cards/000196/files/975_15935.html',
    'https://aozora.gr.jp/cards/000196/files/975_15935.html',
    '  https://www.aozora.gr.jp/cards/000196/files/975_15935.html \n',
    'https://www.aozora.gr.jp/cards/000196/files/975_15935.html#midashi10',
    'https://www.aozora.gr.jp/cards/000196/files/975_15935.html?foo=1',
    'HTTPS://WWW.AOZORA.GR.JP/cards/000196/files/975_15935.html',
    'www.aozora.gr.jp/cards/000196/files/975_15935.html',
    '方丈記 https://www.aozora.gr.jp/cards/000196/files/975_15935.html',
  ])('normalises %j to the canonical https URL', (input) => {
    const link = ok(input);
    expect(link.id).toBe('000196/975_15935');
    expect(link.sourceUrl).toBe(HOJOKI);
  });

  it('accepts other file name shapes', () => {
    expect(ok('https://www.aozora.gr.jp/cards/000148/files/773_14560.html').id).toBe('000148/773_14560');
    expect(ok('https://www.aozora.gr.jp/cards/001779/files/57105_59659.html').fileName).toBe('57105_59659.html');
  });

  it('flags a card page and asks for the XHTML link', () => {
    const r = parseAozoraUrl('https://www.aozora.gr.jp/cards/000196/card975.html');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe('card-page');
    expect(r.message).toContain('いますぐXHTML版で読む');
  });

  it('rejects zip downloads with a helpful message', () => {
    const r = parseAozoraUrl('https://www.aozora.gr.jp/cards/000196/files/975_ruby_15935.zip');
    expect(r).toMatchObject({ ok: false, reason: 'invalid' });
    if (!r.ok) expect(r.message).toContain('いますぐXHTML版で読む');
  });

  it.each([
    '',
    '   ',
    'hello world',
    'not a url at all',
    'https://example.com/cards/000196/files/975_15935.html',
    'https://www.aozora.gr.jp/',
    'https://www.aozora.gr.jp/index_pages/person196.html',
    'https://www.aozora.gr.jp/cards/000196/files/975_15935.txt',
    'https://www.aozora.gr.jp/cards/abc/files/975_15935.html',
    'ftp://www.aozora.gr.jp/cards/000196/files/975_15935.html',
    'https://www.aozora.gr.jp.evil.com/cards/000196/files/975_15935.html',
  ])('rejects %j as invalid', (input) => {
    const r = parseAozoraUrl(input);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe('invalid');
    expect(r.message.length).toBeGreaterThan(10);
  });
});

describe('fetch URLs', () => {
  const link = ok(HOJOKI);

  it('builds the GitHub mirror URL with the same path', () => {
    expect(mirrorUrl(link)).toBe(`${MIRROR_BASE}000196/files/975_15935.html`);
    expect(mirrorUrl(link)).toBe(
      'https://raw.githubusercontent.com/takahashim/aozorabunko_html/master/cards/000196/files/975_15935.html',
    );
  });

  it('builds the proxy URL, trimming trailing slashes and whitespace', () => {
    const expected = 'https://aozora-proxy.example.workers.dev/?url=https%3A%2F%2Fwww.aozora.gr.jp%2Fcards%2F000196%2Ffiles%2F975_15935.html';
    expect(proxyUrl(link, 'https://aozora-proxy.example.workers.dev')).toBe(expected);
    expect(proxyUrl(link, 'https://aozora-proxy.example.workers.dev/')).toBe(expected);
    expect(proxyUrl(link, ' https://aozora-proxy.example.workers.dev// ')).toBe(expected);
  });
});
