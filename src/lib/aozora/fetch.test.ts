import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FetchWorkError, MAX_WORK_BYTES, fetchWorkBytes } from './fetch';
import { mirrorUrl, parseAozoraUrl, proxyUrl } from './url';

const parsed = parseAozoraUrl('https://www.aozora.gr.jp/cards/000196/files/975_15935.html');
if (!parsed.ok) throw new Error('bad test link');
const link = parsed.link;
const PROXY = 'https://proxy.example.dev/';

const bytes = (n: number, fill = 0x41): Uint8Array<ArrayBuffer> => new Uint8Array(n).fill(fill);
const ok = (body: Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) => new Response(body, { status: 200, headers });
const status = (code: number) => new Response('nope', { status: code });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function failure(p: Promise<unknown>): Promise<FetchWorkError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(FetchWorkError);
    return e as FetchWorkError;
  }
  throw new Error('expected a FetchWorkError');
}

describe('fetchWorkBytes', () => {
  it('returns the mirror bytes and reports progress', async () => {
    fetchMock.mockResolvedValueOnce(ok(bytes(1000), { 'content-length': '1000' }));
    const progress: [number, number | undefined][] = [];
    const buf = await fetchWorkBytes(link, { onProgress: (l, t) => progress.push([l, t]) });
    expect(buf.byteLength).toBe(1000);
    expect(new Uint8Array(buf)[0]).toBe(0x41);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(mirrorUrl(link));
    expect(progress.at(-1)).toEqual([1000, 1000]);
  });

  it('drops the total when the body outgrows Content-Length (gzip transfer size)', async () => {
    fetchMock.mockResolvedValueOnce(ok(bytes(2000), { 'content-length': '500' }));
    const progress: [number, number | undefined][] = [];
    await fetchWorkBytes(link, { onProgress: (l, t) => progress.push([l, t]) });
    expect(progress.at(-1)).toEqual([2000, undefined]);
  });

  it('falls back to the proxy when the mirror 404s', async () => {
    fetchMock.mockResolvedValueOnce(status(404)).mockResolvedValueOnce(ok(bytes(10, 0x42)));
    const buf = await fetchWorkBytes(link, { proxyBase: PROXY });
    expect(new Uint8Array(buf)).toEqual(bytes(10, 0x42));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(proxyUrl(link, PROXY));
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://proxy.example.dev/?url=https%3A%2F%2Fwww.aozora.gr.jp%2Fcards%2F000196%2Ffiles%2F975_15935.html',
    );
  });

  it('falls back to the proxy when the mirror request fails outright', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok(bytes(5)));
    const buf = await fetchWorkBytes(link, { proxyBase: PROXY });
    expect(buf.byteLength).toBe(5);
  });

  it('without a proxy, a mirror 404 is not-found and points to Settings', async () => {
    fetchMock.mockResolvedValueOnce(status(404));
    const err = await failure(fetchWorkBytes(link));
    expect(err.kind).toBe('not-found');
    expect(err.message).toMatch(/mirror/);
    expect(err.message).toMatch(/2023/);
    expect(err.message).toMatch(/Settings/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('an empty proxy setting counts as no proxy', async () => {
    fetchMock.mockResolvedValueOnce(status(404));
    const err = await failure(fetchWorkBytes(link, { proxyBase: '   ' }));
    expect(err.kind).toBe('not-found');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('without a proxy, a network failure is kind network', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const err = await failure(fetchWorkBytes(link));
    expect(err.kind).toBe('network');
  });

  it('reports network when both mirror and proxy fail', async () => {
    fetchMock.mockResolvedValueOnce(status(404)).mockResolvedValueOnce(status(502));
    const err = await failure(fetchWorkBytes(link, { proxyBase: PROXY }));
    expect(err.kind).toBe('network');
    expect(err.message).toMatch(/proxy/);
  });

  it('reports not-found when the proxy also 404s', async () => {
    fetchMock.mockResolvedValueOnce(status(404)).mockResolvedValueOnce(status(404));
    const err = await failure(fetchWorkBytes(link, { proxyBase: PROXY }));
    expect(err.kind).toBe('not-found');
  });

  it('is offline without touching the network when navigator.onLine is false', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const err = await failure(fetchWorkBytes(link, { proxyBase: PROXY }));
    expect(err.kind).toBe('offline');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a file whose Content-Length is over the cap', async () => {
    fetchMock.mockResolvedValueOnce(ok(bytes(10), { 'content-length': String(MAX_WORK_BYTES + 1) }));
    const err = await failure(fetchWorkBytes(link, { proxyBase: PROXY }));
    expect(err.kind).toBe('too-large');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops reading once the streamed body passes the cap', async () => {
    const chunk = bytes(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ > 20) controller.close();
        else controller.enqueue(chunk);
      },
    });
    fetchMock.mockResolvedValueOnce(new Response(stream, { status: 200 }));
    const err = await failure(fetchWorkBytes(link));
    expect(err.kind).toBe('too-large');
    expect(sent).toBeLessThanOrEqual(17);
  });

  it('rethrows an abort instead of falling back', async () => {
    const controller = new AbortController();
    controller.abort();
    fetchMock.mockRejectedValueOnce(new DOMException('The operation was aborted.', 'AbortError'));
    await expect(fetchWorkBytes(link, { proxyBase: PROXY, signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
  });
});
