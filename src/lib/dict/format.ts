// OWNER: dict agent. Compact on-disk / in-DB formats written by scripts/build-dict.mjs, plus kana helpers.
import type { DictEntry, DictVariant, KanjiInfo } from '../../types';

/** [pos, gloss, misc?, info?] — misc also carries JMdict field and dialect tags. */
export type CompactSense = [pos: string[], gloss: string[], misc?: string[], info?: string[]];
/** A reading; the tuple form means it applies only to the listed kanji indices. */
export type CompactKana = string | [string, ...number[]];
/**
 * [id, kanji, kana, senses, flags, searchOnlyKanji?, searchOnlyKana?]
 * kanji/kana: display forms, common first. flags bit 0 = common.
 */
export type CompactEntry = [
  id: number,
  kanji: string[],
  kana: CompactKana[],
  senses: CompactSense[],
  flags: number,
  searchOnlyKanji?: string[],
  searchOnlyKana?: string[],
];
/** [literal, on, kun, meanings, strokes, grade, jlpt] — 0 means unknown. */
export type CompactKanji = [c: string, on: string[], kun: string[], meanings: string[], strokes: number, grade: number, jlpt: number];

/** One record of the `entries` store. `k` and `r` back the multiEntry indexes. */
export type StoredEntry = {
  id: number;
  /** every kanji form, display forms first, then search-only forms */
  k: string[];
  /** every kana form (display and search-only), normalised to hiragana, deduplicated */
  r: string[];
  /** the compact entry without the search-only arrays */
  e: CompactEntry;
};

export type ManifestFile = { name: string; bytes: number; entries: number };
export type DictManifest = {
  format: number;
  version: string;
  dictDate?: string;
  variants: Record<DictVariant, { entries: number; bytes: number; files: ManifestFile[] }>;
  kanji: { file: string; bytes: number; count: number };
  /** JMdict tag code -> English description */
  tags?: Record<string, string>;
};

export const SUPPORTED_FORMAT = 1;

/* ---------- kana / kanji helpers ---------- */

const KATAKANA_RE = /[ァ-ヶ]/g;
const KANJI_CHAR_RE = /[㐀-䶿一-鿿豈-﫿\u{20000}-\u{3134F}]/u;
const HAS_KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆〇ヶ\u{20000}-\u{3134F}]/u;
const KANA_ONLY_RE = /^[ぁ-ゟ゠-ヺー-ヿｦ-ﾟ]+$/;

export function toHiragana(s: string): string {
  return s.replace(KATAKANA_RE, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** True when the string has a kanji (or 々〆〇ヶ), i.e. its reading is not just its spelling. */
export function hasKanji(s: string): boolean {
  return HAS_KANJI_RE.test(s);
}

export function isKanaOnly(s: string): boolean {
  return KANA_ONLY_RE.test(s);
}

/** Distinct CJK ideographs in order of appearance (code points, so supplementary-plane kanji work). */
export function kanjiChars(s: string): string[] {
  const out: string[] = [];
  for (const c of s) if (KANJI_CHAR_RE.test(c) && !out.includes(c)) out.push(c);
  return out;
}

/* ---------- decoding ---------- */

export const kanaText = (k: CompactKana): string => (typeof k === 'string' ? k : k[0]);

export function toStoredEntry(e: CompactEntry): StoredEntry {
  const k = e[5]?.length ? [...e[1], ...e[5]] : e[1];
  const r = [...new Set([...e[2].map(kanaText), ...(e[6] ?? [])].map(toHiragana))];
  return { id: e[0], k, r, e: e.length > 5 ? (e.slice(0, 5) as CompactEntry) : e };
}

export function decodeEntry(e: CompactEntry): DictEntry {
  const entry: DictEntry = {
    id: e[0],
    kanji: e[1],
    kana: e[2].map(kanaText),
    senses: e[3].map(([pos, gloss, misc, info]) => {
      const s: DictEntry['senses'][number] = { pos, gloss };
      if (misc?.length) s.misc = misc;
      if (info?.length) s.info = info;
      return s;
    }),
  };
  if (e[4] & 1) entry.common = true;
  return entry;
}

export function decodeKanji(c: CompactKanji): KanjiInfo {
  const k: KanjiInfo = { c: c[0], on: c[1], kun: c[2], meanings: c[3] };
  if (c[4]) k.strokes = c[4];
  if (c[5]) k.grade = c[5];
  if (c[6]) k.jlpt = c[6];
  return k;
}

/* ---------- gzip ---------- */

/**
 * Gunzips `bytes` with DecompressionStream (Safari 16.4+), falling back to fflate.
 * Bytes that do not start with the gzip magic (1f 8b) are returned as is: a server may
 * already have decoded a Content-Encoding: gzip response.
 */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  if (typeof DecompressionStream !== 'undefined' && typeof Blob !== 'undefined' && typeof Response !== 'undefined') {
    try {
      const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      // fall through to fflate
    }
  }
  const { gunzipSync } = await import('fflate');
  return gunzipSync(bytes);
}

export async function parseGzJson<T>(bytes: Uint8Array): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await gunzip(bytes))) as T;
}
