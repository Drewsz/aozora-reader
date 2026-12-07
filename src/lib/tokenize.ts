// OWNER: nlp agent. Main-thread client for the tokeniser Web Worker.
import type { ParsedBlock, Token } from '../types';

/** Load (download + cache on first use) the tokeniser dictionary in the worker. */
export async function initTokenizer(onProgress?: (loaded: number, total: number) => void): Promise<void> {
  throw new Error('not implemented');
}

/** True if tokeniser dictionary files are already in Cache Storage (no network needed). */
export async function tokenizerCached(): Promise<boolean> {
  throw new Error('not implemented');
}

/** Total download size in bytes of the tokeniser dictionary files. */
export async function tokenizerDownloadSize(): Promise<number> {
  throw new Error('not implemented');
}

export async function removeTokenizerCache(): Promise<void> {
  throw new Error('not implemented');
}

/** Tokenise every block (in chunks, in the worker), returning Token[] per block, same order. */
export async function tokenizeBlocks(
  blocks: ParsedBlock[],
  onProgress?: (done: number, total: number) => void,
): Promise<Token[][]> {
  throw new Error('not implemented');
}
