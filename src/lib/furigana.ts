// OWNER: nlp agent. Kana helpers, furigana alignment, merging source ruby with tokens.
import type { Segment, Token } from '../types';

export function katakanaToHiragana(s: string): string {
  throw new Error('not implemented');
}

/** True if s contains a kanji (incl. 々 〆 ヶ and CJK ext.) or a gaiji placeholder. */
export function hasKanji(s: string): boolean {
  throw new Error('not implemented');
}

/** 食べる + たべる -> [["食","た"],["べる",""]]. Falls back to [[surface, reading]] when kana can't be aligned. */
export function alignFurigana(surface: string, reading: string): [string, string][] {
  throw new Error('not implemented');
}

/** Minimal shape of a kuromoji token used by buildTokens. */
export type RawToken = {
  surface_form: string;
  basic_form?: string;
  reading?: string; // katakana, may be undefined or '*'
  pos?: string;
  pos_detail_1?: string;
};

/** Combine a block's source segments with tokeniser output into stored Tokens (source ruby wins). */
export function buildTokens(segments: Segment[], raw: RawToken[]): Token[] {
  throw new Error('not implemented');
}
