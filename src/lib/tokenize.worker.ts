// OWNER: nlp agent. Tokeniser Web Worker: kuromoji (IPADIC) + furigana. Protocol: ./nlp/protocol.ts
/// <reference lib="webworker" />
import type { Segment, Token } from '../types';
import { segmentsToTokens, tokenizeSegments } from './furigana';
import { loadDictionaryBuffers } from './nlp/dictLoader';
import { createTokenizer, type KuromojiTokenizer } from './nlp/kuromoji';
import type { WorkerRequest, WorkerResponse } from './nlp/protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

let tokenizer: KuromojiTokenizer | null = null;
let loading: Promise<KuromojiTokenizer> | null = null;
/** Progress listeners of every init request waiting on the current load. */
const progressIds = new Set<number>();

function post(msg: WorkerResponse) {
  ctx.postMessage(msg);
}

function load(baseUrl: string): Promise<KuromojiTokenizer> {
  if (tokenizer) return Promise.resolve(tokenizer);
  if (!loading) {
    loading = loadDictionaryBuffers(baseUrl, (loaded, total) => {
      for (const id of progressIds) post({ id, type: 'progress', loaded, total });
    })
      .then((buffers) => {
        tokenizer = createTokenizer(buffers);
        return tokenizer;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

function tokenizeBlock(t: KuromojiTokenizer, segments: Segment[]): Token[] {
  if (!segments.length) return [];
  try {
    return tokenizeSegments(segments, (text) => t.tokenize(text));
  } catch (err) {
    console.error('tokenize failed for a block; storing it untokenised', err);
    return segmentsToTokens(segments);
  }
}

async function handle(msg: WorkerRequest) {
  try {
    if (msg.type === 'init') {
      progressIds.add(msg.id);
      try {
        await load(msg.baseUrl);
      } finally {
        progressIds.delete(msg.id);
      }
      post({ id: msg.id, type: 'ready' });
    } else if (msg.type === 'tokenize') {
      const t = tokenizer ?? (loading ? await loading : null);
      if (!t) throw new Error('Tokenizer not initialised');
      post({ id: msg.id, type: 'result', tokens: msg.blocks.map((segs) => tokenizeBlock(t, segs)) });
    }
  } catch (err) {
    post({ id: msg.id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
}

ctx.onmessage = (e: MessageEvent<WorkerRequest>) => {
  void handle(e.data);
};
