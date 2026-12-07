// OWNER: nlp agent. Message protocol between tokenize.ts (main thread) and tokenize.worker.ts.
import type { Segment, Token } from '../../types';

export type WorkerRequest =
  /** Load the dictionary (Cache Storage first, else network) and build the tokenizer. Idempotent. */
  | { id: number; type: 'init'; baseUrl: string }
  /** Tokenise blocks (each = the block's segments). Requires a finished init. */
  | { id: number; type: 'tokenize'; blocks: Segment[][] };

export type WorkerResponse =
  | { id: number; type: 'progress'; loaded: number; total: number } // init download progress, bytes
  | { id: number; type: 'ready' } // init done
  | { id: number; type: 'result'; tokens: Token[][] } // tokenize done, same order as request
  | { id: number; type: 'error'; message: string };
