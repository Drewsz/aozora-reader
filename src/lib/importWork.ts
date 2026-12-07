// OWNER: shell agent. Orchestrates adding one work: validate → duplicate check → fetch →
// decode/parse → tokenise → save. All user-facing failures surface as ImportError.
import type { Block, ParsedBlock, Token, Work } from '../types';
import { parseAozoraUrl } from './aozora/url';
import { fetchWorkBytes, FetchWorkError } from './aozora/fetch';
import { decodeAozora, parseAozoraHtml } from './aozora/parse';
import { initTokenizer, tokenizeBlocks } from './tokenize';
import { getWork, saveWork } from './storage';

export type ImportStage =
  | { stage: 'check' }
  | { stage: 'fetch'; loaded: number; total?: number }
  | { stage: 'parse' }
  /** Only emitted when the tokeniser dictionary still has to be downloaded. */
  | { stage: 'prepare'; loaded: number; total: number }
  | { stage: 'tokenize'; done: number; total: number }
  | { stage: 'save' };

export type ImportErrorKind =
  | 'invalid'
  | 'card-page'
  | 'offline'
  | 'not-found'
  | 'network'
  | 'too-large'
  | 'parse'
  | 'tokenizer'
  | 'storage'
  | 'aborted'
  | 'unknown';

export class ImportError extends Error {
  constructor(
    public kind: ImportErrorKind,
    message: string,
    /** True when setting (or fixing) the fetch proxy in Settings may help. */
    public suggestProxy = false,
  ) {
    super(message);
    this.name = 'ImportError';
  }
}

export type ImportOptions = {
  proxyBase?: string;
  signal?: AbortSignal;
  onProgress?: (stage: ImportStage) => void;
};

export type ImportResult = { id: string; existed: boolean };

export function isAbortError(err: unknown): boolean {
  if (err instanceof ImportError) return err.kind === 'aborted';
  return typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError';
}

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new ImportError('aborted', 'Import cancelled.');
}

function messageOf(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}

/** User-facing message for a failed download. */
export function fetchErrorMessage(err: FetchWorkError, proxyBase?: string): ImportError {
  const hasProxy = !!proxyBase?.trim();
  switch (err.kind) {
    case 'offline':
      return new ImportError(
        'offline',
        'You’re offline. Adding a work needs a connection; works already in your library still open offline.',
      );
    case 'not-found':
      return hasProxy
        ? new ImportError(
            'not-found',
            'This work could not be found, neither in the mirror nor through your proxy. Check that the link opens on aozora.gr.jp.',
            true,
          )
        : new ImportError(
            'not-found',
            'This work isn’t in the GitHub mirror yet (works added to Aozora Bunko recently are often missing). Set a fetch proxy in Settings to download it from aozora.gr.jp.',
            true,
          );
    case 'too-large':
      return new ImportError('too-large', 'This file is too large to import.');
    case 'network':
    default:
      return new ImportError(
        'network',
        hasProxy
          ? 'The work could not be downloaded (network error). Check your connection and the proxy address in Settings, then try again.'
          : 'The work could not be downloaded (network error). Check your connection and try again.',
        hasProxy,
      );
  }
}

/** Characters of body text: every non-blank block, whitespace excluded, counted in code points. */
export function countChars(blocks: ParsedBlock[]): number {
  let n = 0;
  for (const b of blocks) {
    if (b.kind === 'blank') continue;
    for (const seg of b.segments) {
      for (const ch of seg.text) if (!/\s/u.test(ch)) n++;
    }
  }
  return n;
}

/** Build the stored blocks from parser output and tokeniser output (same order). */
export function buildBlocks(workId: string, parsed: ParsedBlock[], tokens: Token[][]): Block[] {
  return parsed.map((pb, index) => {
    const block: Block = { workId, index, kind: pb.kind, tokens: tokens[index] ?? [] };
    if (pb.level !== undefined) block.level = pb.level;
    if (pb.indent) block.indent = pb.indent;
    return block;
  });
}

/**
 * Import one work from a pasted Aozora link.
 * Resolves `{ id, existed: true }` without fetching when the work is already saved.
 * Throws ImportError (with a message suitable for the UI) on failure; kind 'aborted' on cancel.
 */
export async function importWork(input: string, opts: ImportOptions = {}): Promise<ImportResult> {
  const { proxyBase, signal, onProgress } = opts;
  const report = (s: ImportStage) => {
    if (!signal?.aborted) onProgress?.(s);
  };

  // 1. Validate.
  checkAborted(signal);
  report({ stage: 'check' });
  let parsedLink: ReturnType<typeof parseAozoraUrl>;
  try {
    parsedLink = parseAozoraUrl(input);
  } catch (err) {
    throw new ImportError('invalid', `Could not read this link: ${messageOf(err)}`);
  }
  if (!parsedLink.ok) {
    const fallback =
      parsedLink.reason === 'card-page'
        ? 'This is a card page (図書カード). Open 「いますぐXHTML版で読む」 on it and paste that link instead.'
        : 'This isn’t an Aozora Bunko text link. Paste a link like https://www.aozora.gr.jp/cards/000879/files/127_15260.html';
    throw new ImportError(parsedLink.reason, parsedLink.message || fallback);
  }
  const link = parsedLink.link;

  // 2. Duplicate check: the path is the id.
  let existing: Work | undefined;
  try {
    existing = await getWork(link.id);
  } catch (err) {
    throw new ImportError('storage', `Could not open the library on this device: ${messageOf(err)}`);
  }
  if (existing) return { id: link.id, existed: true };

  // 3. Fetch.
  checkAborted(signal);
  report({ stage: 'fetch', loaded: 0 });
  let bytes: ArrayBuffer;
  try {
    bytes = await fetchWorkBytes(link, {
      proxyBase: proxyBase?.trim() || undefined,
      signal,
      onProgress: (loaded, total) => report({ stage: 'fetch', loaded, total }),
    });
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw new ImportError('aborted', 'Import cancelled.');
    if (err instanceof FetchWorkError) throw fetchErrorMessage(err, proxyBase);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw fetchErrorMessage(new FetchWorkError('offline', messageOf(err)), proxyBase);
    }
    throw new ImportError('network', `The work could not be downloaded: ${messageOf(err)}`, true);
  }

  // 4–6. Decode and parse.
  checkAborted(signal);
  report({ stage: 'parse' });
  let parsed: ReturnType<typeof parseAozoraHtml>;
  try {
    parsed = parseAozoraHtml(decodeAozora(bytes));
  } catch (err) {
    throw new ImportError(
      'parse',
      `This file couldn’t be read as an Aozora Bunko text (${messageOf(err)}).`,
    );
  }
  if (!parsed.blocks.length) {
    throw new ImportError('parse', 'No text was found in this file. Is it the XHTML version of the work?');
  }

  // 7–8. Tokenise (readings + furigana).
  checkAborted(signal);
  let tokens: Token[][];
  try {
    await initTokenizer((loaded, total) => report({ stage: 'prepare', loaded, total }));
    checkAborted(signal);
    const total = parsed.blocks.length;
    report({ stage: 'tokenize', done: 0, total });
    tokens = await tokenizeBlocks(parsed.blocks, (done, t) => report({ stage: 'tokenize', done, total: t }));
  } catch (err) {
    if (err instanceof ImportError) throw err;
    if (signal?.aborted) throw new ImportError('aborted', 'Import cancelled.');
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new ImportError(
      'tokenizer',
      offline
        ? 'The reading data (tokeniser) isn’t downloaded yet and you’re offline. Connect once to download it.'
        : `Adding readings failed: ${messageOf(err)}`,
    );
  }
  checkAborted(signal);

  // 9. Save.
  report({ stage: 'save' });
  const now = Date.now();
  const blocks = buildBlocks(link.id, parsed.blocks, tokens);
  const work: Work = {
    id: link.id,
    sourceUrl: link.sourceUrl,
    title: parsed.title || link.fileName.replace(/\.html?$/, ''),
    author: parsed.author,
    addedAt: now,
    openedAt: now,
    charCount: countChars(parsed.blocks),
    blockCount: blocks.length,
    biblio: parsed.biblio,
    position: { block: 0, offset: 0 },
    progress: 0,
  };
  if (parsed.translator) work.translator = parsed.translator;
  try {
    await saveWork(work, blocks);
  } catch (err) {
    const quota = (err as { name?: string })?.name === 'QuotaExceededError';
    throw new ImportError(
      'storage',
      quota
        ? 'There isn’t enough storage space on this device to save the work.'
        : `Saving the work failed: ${messageOf(err)}`,
    );
  }
  return { id: link.id, existed: false };
}
