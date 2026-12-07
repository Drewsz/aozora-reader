// OWNER: nlp agent. Builds a kuromoji tokenizer from already-decompressed dictionary buffers.
// Uses @sglkc/kuromoji internals (DynamicDictionaries + Tokenizer); neither touches node built-ins,
// so the same code runs in a Vite module worker and in Node (tests).
import DynamicDictionaries from '@sglkc/kuromoji/src/dict/DynamicDictionaries.js';
import Tokenizer from '@sglkc/kuromoji/src/Tokenizer.js';
import type { RawToken } from '../furigana';
import type { DictFileName } from './dictConfig';

export type KuromojiToken = RawToken & {
  word_type: string;
  pos: string;
  pos_detail_1: string;
  basic_form: string;
};

export interface KuromojiTokenizer {
  tokenize(text: string): KuromojiToken[];
}

/** buffers: decompressed contents of each dictionary file. */
export function createTokenizer(buffers: Record<DictFileName, ArrayBuffer>): KuromojiTokenizer {
  const b = buffers;
  const dic = new DynamicDictionaries();
  dic.loadTrie(new Int32Array(b['base.dat.gz']), new Int32Array(b['check.dat.gz']));
  dic.loadTokenInfoDictionaries(
    new Uint8Array(b['tid.dat.gz']),
    new Uint8Array(b['tid_pos.dat.gz']),
    new Uint8Array(b['tid_map.dat.gz']),
  );
  dic.loadConnectionCosts(new Int16Array(b['cc.dat.gz']));
  dic.loadUnknownDictionaries(
    new Uint8Array(b['unk.dat.gz']),
    new Uint8Array(b['unk_pos.dat.gz']),
    new Uint8Array(b['unk_map.dat.gz']),
    new Uint8Array(b['unk_char.dat.gz']),
    new Uint32Array(b['unk_compat.dat.gz']),
    new Uint8Array(b['unk_invoke.dat.gz']),
  );
  return new Tokenizer(dic) as unknown as KuromojiTokenizer;
}
