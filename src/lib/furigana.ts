// OWNER: nlp agent. Kana helpers, furigana alignment, merging source ruby with tokens.
// Pure functions: used by the tokeniser worker (tokenize.worker.ts) and by the UI.
import type { Segment, Token } from '../types';

/* ---------- Character classes ---------- */

// CJK Unified Ideographs (URO + ext. A), compatibility ideographs, ext. B–H (astral, needs the
// `u` flag), iteration / abbreviation marks used inside kanji words (々 〆 ヶ 〇 〻), the gaiji
// placeholder 〓 and the BMP private-use area (some sources map gaiji there).
const KANJI_CLASS =
  '\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\u{20000}-\\u{323AF}々〆ヶ〇〻〓\\uE000-\\uF8FF';
const KANJI_RE = new RegExp(`[${KANJI_CLASS}]`, 'u');
const KANJI_CHAR_RE = new RegExp(`^[${KANJI_CLASS}]$`, 'u');
/** Only kana (hiragana, katakana incl. ゐゑヰヱヴ, small kana, ー and kana iteration marks). */
const KANA_ONLY_RE = /^[ぁ-ゟァ-ヿ]+$/;
/** Kana iteration marks: in the surface they stand for the previous kana of the reading. */
const KANA_ITERATION = new Set(['ゝ', 'ゞ', 'ヽ', 'ヾ']);

/** ァ..ヶ and ヽヾ -> ぁ..ゖ and ゝゞ (incl. ヴ -> ゔ, ヰ -> ゐ, ヱ -> ゑ). ー and ヷ..ヺ are left alone. */
export function katakanaToHiragana(s: string): string {
  return s.replace(/[ァ-ヶヽヾ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

/** True if s contains a kanji (incl. 々 〆 ヶ and CJK ext.) or a gaiji placeholder. */
export function hasKanji(s: string): boolean {
  return KANJI_RE.test(s);
}

function isKanjiChar(ch: string): boolean {
  return KANJI_CHAR_RE.test(ch);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* ---------- Furigana alignment ---------- */

/** 食べる + たべる -> [["食","た"],["べる",""]]. Falls back to [[surface, reading]] when kana can't be aligned. */
export function alignFurigana(surface: string, reading: string): [string, string][] {
  if (!surface) return [];
  const hira = katakanaToHiragana(reading ?? '');

  // Split the surface into alternating kanji / non-kanji runs (code-point aware).
  const runs: { text: string; kanji: boolean }[] = [];
  for (const ch of surface) {
    const kanji = isKanjiChar(ch);
    const last = runs[runs.length - 1];
    if (last && last.kanji === kanji) last.text += ch;
    else runs.push({ text: ch, kanji });
  }
  if (!runs.some((r) => r.kanji)) return [[surface, '']];
  if (!hira) return [[surface, '']];
  if (runs.length === 1) return [[surface, hira]];

  // Each kanji run is a lazy group; kana runs must match literally (katakana compared as hiragana).
  let pattern = '^';
  for (const run of runs) {
    if (run.kanji) {
      pattern += '(.+?)';
    } else {
      for (const ch of run.text) {
        pattern += KANA_ITERATION.has(ch) ? '.' : escapeRegExp(katakanaToHiragana(ch));
      }
    }
  }
  pattern += '$';

  const m = new RegExp(pattern, 'u').exec(hira);
  if (!m) return [[surface, hira]];
  const out: [string, string][] = [];
  let g = 1;
  for (const run of runs) out.push([run.text, run.kanji ? m[g++] : '']);
  return out;
}

/* ---------- Building stored tokens ---------- */

/** Minimal shape of a kuromoji token used by buildTokens. */
export type RawToken = {
  surface_form: string;
  basic_form?: string;
  reading?: string; // katakana, may be undefined or '*'
  pos?: string;
  pos_detail_1?: string;
};

/** POS label for note (gaiji / editorial) tokens. */
export const NOTE_POS = '記号,外字';

function isNoteSegment(seg: Segment): boolean {
  return typeof seg.note === 'string';
}

function validBase(raw: RawToken | null): string | undefined {
  const b = raw?.basic_form;
  return b && b !== '*' ? b : undefined;
}

/** Hiragana reading of a raw token, or undefined when kuromoji has none ('*', missing, non-kana). */
function validReading(raw: RawToken | null): string | undefined {
  const r = raw?.reading;
  if (!r || r === '*' || !KANA_ONLY_RE.test(r)) return undefined;
  return katakanaToHiragana(r);
}

function posOf(raw: RawToken | null): string | undefined {
  if (!raw?.pos || raw.pos === '*') return undefined;
  return `${raw.pos},${raw.pos_detail_1 || '*'}`;
}

/** Reading of a run list: source/generated readings, kana runs read as themselves. */
function runsReading(runs: [string, string][]): string {
  return runs.map(([text, r]) => katakanaToHiragana(r || text)).join('');
}

type RubySpan = { start: number; end: number; text: string; ruby: string };
type Span = {
  start: number;
  end: number;
  raw: RawToken | null;
  /** Start of the raw token (or gap) this span was cut from. */
  rawStart: number;
  /** Span covers its whole raw token. */
  whole: boolean;
};
type Piece = Span & {
  kind: 'plain' | 'member' | 'container';
  /** member: the ruby segment the piece lies inside. */
  ruby?: RubySpan;
  /** container: the ruby segments fully inside the piece. */
  rubies?: RubySpan[];
};

/** Lay raw tokens over the text; anything they don't cover becomes a gap span (raw = null). */
function mapRaw(text: string, raw: RawToken[]): Span[] {
  const spans: Span[] = [];
  let cur = 0;
  for (const t of raw) {
    const s = t.surface_form;
    if (!s) continue;
    if (text.startsWith(s, cur)) {
      spans.push({ start: cur, end: cur + s.length, raw: t, rawStart: cur, whole: true });
      cur += s.length;
      continue;
    }
    const idx = text.indexOf(s, cur);
    if (idx < 0) continue; // not in the text (shouldn't happen): ignore it
    spans.push({ start: cur, end: idx, raw: null, rawStart: cur, whole: true });
    spans.push({ start: idx, end: idx + s.length, raw: t, rawStart: idx, whole: true });
    cur = idx + s.length;
  }
  if (cur < text.length) spans.push({ start: cur, end: text.length, raw: null, rawStart: cur, whole: true });
  return spans;
}

function cutAt(start: number, end: number, points: number[]): [number, number][] {
  const inner = [...new Set(points.filter((p) => p > start && p < end))].sort((a, b) => a - b);
  const out: [number, number][] = [];
  let s = start;
  for (const p of inner) {
    out.push([s, p]);
    s = p;
  }
  out.push([s, end]);
  return out;
}

/**
 * Combine a block's source segments with tokeniser output into stored Tokens (source ruby wins).
 *
 * `raw` must cover the concatenated text of the block's non-note segments, in order (the text
 * between note segments tokenised separately; see tokenizeSegments). Each note segment becomes
 * exactly one token. Guarantees: tokens' `s` concatenated === all segment texts concatenated,
 * and each token's ruby runs concatenated === its `s`.
 */
export function buildTokens(segments: Segment[], raw: RawToken[]): Token[] {
  // 1. Plain text (notes removed), ruby spans and note insertion points.
  let text = '';
  const rubies: RubySpan[] = [];
  const notes: { at: number; seg: Segment }[] = [];
  for (const seg of segments) {
    if (isNoteSegment(seg)) {
      notes.push({ at: text.length, seg });
      continue;
    }
    if (!seg.text) continue;
    if (seg.ruby && seg.ruby.trim()) {
      rubies.push({ start: text.length, end: text.length + seg.text.length, text: seg.text, ruby: seg.ruby });
    }
    text += seg.text;
  }

  // 2. Raw tokens -> spans; split hard at note positions (tokens never straddle a note).
  const notePoints = notes.map((n) => n.at);
  const spans: Span[] = [];
  for (const sp of mapRaw(text, raw)) {
    for (const [s, e] of cutAt(sp.start, sp.end, notePoints)) {
      spans.push({ ...sp, start: s, end: e, whole: s === sp.start && e === sp.end });
    }
  }

  // 3. Classify spans against ruby segments -> pieces.
  const pieces: Piece[] = [];
  let ri = 0; // first ruby span that may overlap the current span (both lists are sorted)
  for (const sp of spans) {
    while (ri < rubies.length && rubies[ri].end <= sp.start) ri++;
    const overlapping: RubySpan[] = [];
    for (let k = ri; k < rubies.length && rubies[k].start < sp.end; k++) overlapping.push(rubies[k]);
    for (const p of classify(text, sp, overlapping)) pieces.push(p);
  }

  // 4. Emit tokens in order, notes interleaved at their positions.
  const out: Token[] = [];
  let ni = 0;
  const flushNotes = (upTo: number) => {
    while (ni < notes.length && notes[ni].at <= upTo) out.push(noteToken(notes[ni++].seg));
  };
  for (let i = 0; i < pieces.length; ) {
    const p = pieces[i];
    flushNotes(p.start);
    if (p.kind === 'member' && p.ruby) {
      let j = i;
      while (j + 1 < pieces.length && pieces[j + 1].kind === 'member' && pieces[j + 1].ruby === p.ruby) j++;
      out.push(mergedRubyToken(p.ruby, pieces.slice(i, j + 1)));
      i = j + 1;
    } else if (p.kind === 'container') {
      out.push(containerToken(text, p));
      i++;
    } else {
      out.push(plainToken(text, p));
      i++;
    }
  }
  flushNotes(Infinity);
  return out;
}

/** Relate one span to the ruby segments it overlaps (sorted, non-overlapping). */
function classify(text: string, sp: Span, overlapping: RubySpan[]): Piece[] {
  const mk = (start: number, end: number, extra: Partial<Piece>): Piece => ({
    ...sp,
    start,
    end,
    whole: sp.whole && start === sp.start && end === sp.end,
    kind: 'plain',
    ...extra,
  });

  if (overlapping.length === 0) return [mk(sp.start, sp.end, {})];
  const [first] = overlapping;
  if (overlapping.length === 1 && first.start <= sp.start && sp.end <= first.end) {
    return [mk(sp.start, sp.end, { kind: 'member', ruby: first })];
  }
  if (overlapping.every((r) => r.start >= sp.start && r.end <= sp.end)) {
    // Token longer than its ruby segment(s), e.g. 剥げ with ruby only on 剥: keep it whole if the
    // uncovered rest is kana (okurigana), so it reads [[剥,は],[げ,'']].
    let rest = '';
    let cur = sp.start;
    for (const r of overlapping) {
      rest += text.slice(cur, r.start);
      cur = r.end;
    }
    rest += text.slice(cur, sp.end);
    if (!hasKanji(rest)) return [mk(sp.start, sp.end, { kind: 'container', rubies: overlapping })];
  }
  // Token straddles a ruby segment boundary: split it at the boundaries.
  const points = overlapping.flatMap((r) => [r.start, r.end]);
  return cutAt(sp.start, sp.end, points).map(([s, e]) => {
    const inside = overlapping.find((r) => r.start <= s && e <= r.end);
    return inside ? mk(s, e, { kind: 'member', ruby: inside }) : mk(s, e, {});
  });
}

function noteToken(seg: Segment): Token {
  const t: Token = { s: seg.text, pos: NOTE_POS, note: seg.note };
  if (seg.ruby && seg.ruby.trim()) {
    t.r = katakanaToHiragana(seg.ruby);
    t.ruby = [[seg.text, seg.ruby]];
    t.fromSource = true;
  }
  return t;
}

/** One token for a whole ruby segment (tokens inside it merged), e.g. 檜+皮+色 -> 檜皮色(ひわだいろ). */
function mergedRubyToken(r: RubySpan, members: Piece[]): Token {
  const first = members[0];
  const t: Token = { s: r.text };
  if (members.length === 1 && first.whole && first.start === r.start && first.end === r.end) {
    const b = validBase(first.raw);
    if (b && b !== r.text) t.b = b;
  }
  t.r = katakanaToHiragana(r.ruby);
  const pos = posOf(first.raw);
  if (pos) t.pos = pos;
  t.ruby = [[r.text, r.ruby]];
  t.fromSource = true;
  return t;
}

/** A token that contains whole ruby segments plus kana, e.g. 剥げ -> [[剥,は],[げ,'']]. */
function containerToken(text: string, p: Piece): Token {
  const s = text.slice(p.start, p.end);
  const runs: [string, string][] = [];
  let cur = p.start;
  for (const r of p.rubies ?? []) {
    if (cur < r.start) runs.push([text.slice(cur, r.start), '']);
    runs.push([r.text, r.ruby]);
    cur = r.end;
  }
  if (cur < p.end) runs.push([text.slice(cur, p.end), '']);
  const t: Token = { s };
  if (p.whole) {
    const b = validBase(p.raw);
    if (b && b !== s) t.b = b;
  }
  t.r = runsReading(runs);
  const pos = posOf(p.raw);
  if (pos) t.pos = pos;
  t.ruby = runs;
  t.fromSource = true;
  return t;
}

function plainToken(text: string, p: Piece): Token {
  const s = text.slice(p.start, p.end);
  const t: Token = { s };
  if (!p.raw) return t;
  if (p.whole) {
    const b = validBase(p.raw);
    if (b && b !== s) t.b = b;
  }
  let ruby: [string, string][] | undefined;
  if (hasKanji(s)) {
    const reading = validReading(p.raw);
    if (reading && p.whole) {
      t.r = reading;
      ruby = alignFurigana(s, reading);
    } else if (reading) {
      // A slice of a token: usable only if the cut falls between alignment runs.
      const runs = sliceRuns(alignFurigana(p.raw.surface_form, reading), p.start - p.rawStart, p.end - p.rawStart);
      if (runs && runs.some(([, r]) => r)) {
        t.r = runsReading(runs);
        ruby = runs;
      }
    }
  }
  const pos = posOf(p.raw);
  if (pos) t.pos = pos;
  if (ruby) t.ruby = ruby;
  return t;
}

/** Runs covering exactly [from, to) of the aligned surface, or null if a boundary splits a run. */
function sliceRuns(runs: [string, string][], from: number, to: number): [string, string][] | null {
  const out: [string, string][] = [];
  let off = 0;
  let started = false;
  for (const run of runs) {
    const end = off + run[0].length;
    if (off === from) started = true;
    if (started) {
      if (end > to) return null;
      out.push(run);
      if (end === to) return out;
    } else if (off < from && from < end) {
      return null;
    }
    off = end;
  }
  return null;
}

/**
 * Tokenise one block: the text between note segments is tokenised separately (notes are never
 * tokenised), then merged with the source ruby by buildTokens.
 */
export function tokenizeSegments(segments: Segment[], tokenize: (text: string) => RawToken[]): Token[] {
  const raw: RawToken[] = [];
  let run = '';
  const flush = () => {
    if (!run) return;
    for (const t of tokenize(run)) raw.push(t);
    run = '';
  };
  for (const seg of segments) {
    if (isNoteSegment(seg)) flush();
    else run += seg.text;
  }
  flush();
  return buildTokens(segments, raw);
}

/** Fallback when tokenising fails: one token per segment, source ruby kept. */
export function segmentsToTokens(segments: Segment[]): Token[] {
  return segments.map((seg) => {
    if (isNoteSegment(seg)) return noteToken(seg);
    const t: Token = { s: seg.text };
    if (seg.ruby && seg.ruby.trim()) {
      t.r = katakanaToHiragana(seg.ruby);
      t.ruby = [[seg.text, seg.ruby]];
      t.fromSource = true;
    }
    return t;
  });
}
