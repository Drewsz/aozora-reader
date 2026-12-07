// Shared data contracts. Every module codes against these; change only with the integrator.

/** A saved work (one record per work in the library). */
export type Work = {
  id: string; // "<authorId>/<fileName without .html>", e.g. "000196/975_15935"
  sourceUrl: string; // canonical https://www.aozora.gr.jp/cards/... link
  title: string;
  author: string;
  translator?: string;
  addedAt: number;
  openedAt: number; // last opened (ms); library is sorted by this, desc
  readAt?: number; // last time the reading position moved (ms); drives "Continue reading"
  charCount: number; // characters of body text
  blockCount: number;
  biblio: string; // plain text of the bibliographic block (newline separated lines)
  /** block: index of the first visible block; offset: fraction 0..1 of that block scrolled past. */
  position: { block: number; offset: number };
  progress: number; // 0..1, how far through the work
};

export type BlockKind = 'p' | 'heading' | 'indent' | 'note' | 'blank';

/** One stored block of a work (one IndexedDB record each). */
export type Block = {
  workId: string;
  index: number;
  kind: BlockKind;
  level?: 1 | 2 | 3; // headings: 1 = 大見出し, 2 = 中見出し, 3 = 小見出し
  indent?: number; // in em, from jisage_N / margin-left (0 or undefined = none)
  tokens: Token[];
};

/**
 * One word as produced by the tokeniser, enriched with furigana.
 * Compact on purpose (a novel has ~100k tokens):
 *  - `b` omitted when equal to `s`
 *  - `r` omitted when `s` contains no kanji
 *  - `ruby` present only when `s` contains kanji (or gaiji) or the source supplied a reading
 */
export type Token = {
  s: string; // surface
  b?: string; // base (dictionary) form
  r?: string; // reading of the surface, in hiragana
  pos?: string; // kuromoji "pos,pos_detail_1", e.g. "名詞,一般", "助詞,格助詞", "記号,句点"
  ruby?: [string, string][]; // [text run, reading or ""] pairs; concatenated runs === s
  fromSource?: boolean; // reading came from the Aozora file's <ruby>
  note?: string; // gaiji / editorial description (e.g. "「てへん＋丑」、第4水準2-12-93"); such tokens are not dictionary-looked-up
};

/** Parser output (before tokenising). */
export type Segment = {
  text: string;
  ruby?: string; // reading supplied by the source file (<rt>), for exactly `text`
  /** Gaiji / editorial note. A segment with a note becomes exactly one Token (never split, never tokenised). */
  note?: string;
};

export type ParsedBlock = {
  kind: BlockKind;
  level?: 1 | 2 | 3;
  indent?: number;
  segments: Segment[];
};

export type ParsedWork = {
  title: string;
  author: string;
  translator?: string;
  biblio: string;
  blocks: ParsedBlock[];
};

export type AozoraLink = {
  id: string; // "000196/975_15935"
  authorId: string; // "000196"
  fileName: string; // "975_15935.html"
  sourceUrl: string; // "https://www.aozora.gr.jp/cards/000196/files/975_15935.html"
};

/* ---------- Dictionary ---------- */

export type DictSense = {
  pos: string[]; // JMdict part-of-speech tags, e.g. ["v5k-s", "vi"]
  gloss: string[]; // English glosses
  misc?: string[]; // JMdict misc tags, e.g. ["uk", "arch"]
  info?: string[];
};

export type DictEntry = {
  id: number;
  kanji: string[]; // written forms, common first
  kana: string[]; // readings, common first
  senses: DictSense[];
  common?: boolean;
};

export type KanjiInfo = {
  c: string; // the character
  on: string[];
  kun: string[];
  meanings: string[];
  strokes?: number;
  grade?: number;
  jlpt?: number;
};

export type LookupMethod = 'base+reading' | 'base' | 'surface' | 'longest' | 'kanji' | 'none';

export type LookupResult = {
  surface: string; // the tapped token as written
  base?: string; // its dictionary form, when different from surface
  reading?: string; // reading of the tapped token (hiragana)
  matched: string; // the string that matched in the dictionary
  method: LookupMethod;
  entries: DictEntry[]; // best first, at most ~5
  kanji: KanjiInfo[]; // per-kanji info for the tapped surface (always filled when available)
  consumed: number; // tokens covered by the match, starting at the tapped token (>= 1)
};

export type DictVariant = 'common' | 'full';

export type DictStatus =
  | { installed: false }
  | {
      installed: true;
      variant: DictVariant;
      version: string;
      entryCount: number;
      kanjiCount: number;
      installedAt: number;
    };

/* ---------- Reader settings ---------- */

export type FuriganaMode = 'all' | 'source' | 'off';
export type Theme = 'light' | 'sepia' | 'dark';
export type WritingMode = 'horizontal' | 'vertical';

export type ReaderSettings = {
  fontSize: number; // px, 14..32
  lineHeight: number; // unitless, 1.6..3.0
  theme: Theme;
  furigana: FuriganaMode;
  writingMode: WritingMode;
};
