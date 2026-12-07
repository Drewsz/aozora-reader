// OWNER: nlp agent. Types for the two @sglkc/kuromoji internals we import directly (CommonJS).
// We bypass kuromoji's own loaders (node `path`/`fs`, XHR) and feed it buffers ourselves.

declare module '@sglkc/kuromoji/src/dict/DynamicDictionaries.js' {
  class DynamicDictionaries {
    loadTrie(base: Int32Array, check: Int32Array): DynamicDictionaries;
    loadTokenInfoDictionaries(tokenInfo: Uint8Array, pos: Uint8Array, targetMap: Uint8Array): DynamicDictionaries;
    loadConnectionCosts(cc: Int16Array): DynamicDictionaries;
    loadUnknownDictionaries(
      unk: Uint8Array,
      unkPos: Uint8Array,
      unkMap: Uint8Array,
      catMap: Uint8Array,
      compatCatMap: Uint32Array,
      invokeDef: Uint8Array,
    ): DynamicDictionaries;
  }
  export default DynamicDictionaries;
}

declare module '@sglkc/kuromoji/src/Tokenizer.js' {
  type IpadicFeatures = {
    word_id: number;
    word_type: string;
    word_position: number;
    surface_form: string;
    pos: string;
    pos_detail_1: string;
    pos_detail_2: string;
    pos_detail_3: string;
    conjugated_type: string;
    conjugated_form: string;
    basic_form: string;
    reading?: string;
    pronunciation?: string;
  };
  class Tokenizer {
    constructor(dic: unknown);
    tokenize(text: string): IpadicFeatures[];
  }
  export default Tokenizer;
}
