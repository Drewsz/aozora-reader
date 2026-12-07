// OWNER: dict agent. Lookup chain for a tapped token.
import type { KanjiInfo, LookupMethod, LookupResult, Token } from '../../types';
import { openDictDb, type DictDB } from './db';
import {
  decodeEntry,
  hasKanji,
  isKanaOnly,
  kanaText,
  kanjiChars,
  toHiragana,
  type StoredEntry,
} from './format';

const MAX_SPAN = 10; // chars, for matches across following tokens
const MAX_ENTRIES = 5;
const MIN_PREFIX = 2; // shortest prefix accepted by the longest-match fallback

/* ---------- token helpers ---------- */

const posMajor = (t: Token | undefined) => t?.pos?.split(',')[0] ?? '';
const baseOf = (t: Token) => (t.b && t.b !== '*' ? t.b : t.s);
/** Hiragana reading of a token, or undefined when unknown. */
const readingOf = (t: Token) => (t.r ? toHiragana(t.r) : isKanaOnly(t.s) ? toHiragana(t.s) : undefined);

/** Tokens a match may never extend into. */
const isBarrier = (t: Token) => !!t.note || posMajor(t) === '記号' || !t.s.trim();
/** Grammar tokens: a compound is not preferred over the tapped word when it runs into these. */
const COMPOUND_STOP = new Set(['助詞', '助動詞', '記号', 'フィラー', 'その他']);

/**
 * Readings the dictionary (base) form may have, derived from the surface reading:
 * 行った/いった + 行く: shared stem 行 reads い (いった minus った), so the base reads いく.
 */
export function deriveBaseReadings(surface: string, reading: string | undefined, base: string): string[] {
  if (!hasKanji(base)) return [toHiragana(base)];
  if (!reading) return [];
  const r = toHiragana(reading);
  if (base === surface) return [r];
  let p = 0;
  while (p < surface.length && p < base.length && surface[p] === base[p]) p++;
  const sTail = surface.slice(p);
  const bTail = base.slice(p);
  if (p === 0 || hasKanji(sTail) || hasKanji(bTail)) return [];
  const tail = toHiragana(sTail);
  if (!r.endsWith(tail)) return [];
  const stem = r.slice(0, r.length - tail.length);
  if (!stem) return [];
  const out = [stem + toHiragana(bTail)];
  // 来る (くる) is the one verb whose kanji reading changes with inflection: 来た/きた, 来ない/こない
  if (base.endsWith('来る') && p === base.length - 1 && /[きこ]$/.test(stem)) out.unshift(stem.slice(0, -1) + 'くる');
  return out;
}

/* ---------- ranking ---------- */

const POS_RULES: Record<string, (p: string) => boolean> = {
  動詞: (p) => /^v/.test(p) && p !== 'vs',
  形容詞: (p) => /^adj-(i|ix|ku|shiku)$/.test(p),
  副詞: (p) => p === 'adv' || p === 'adv-to',
  連体詞: (p) => p === 'adj-pn' || p === 'adj-f',
  接続詞: (p) => p === 'conj',
  感動詞: (p) => p === 'int',
  助詞: (p) => p === 'prt',
  助動詞: (p) => p.startsWith('aux'),
  接頭詞: (p) => p === 'pref' || p === 'n-pref',
};

function posRule(pos: string | undefined): ((p: string) => boolean) | null {
  if (!pos) return null;
  const [major, minor] = pos.split(',');
  if (major !== '名詞') return POS_RULES[major] ?? null;
  switch (minor) {
    case '形容動詞語幹':
      return (p) => p === 'adj-na' || p.startsWith('n');
    case 'サ変接続':
      return (p) => p === 'vs' || p.startsWith('n');
    case '数':
      return (p) => p === 'num' || p.startsWith('n');
    case '代名詞':
      return (p) => p === 'pn';
    case '接尾':
      return (p) => p === 'suf' || p === 'n-suf' || p === 'ctr';
    case '副詞可能':
      return (p) => p.startsWith('n') || p.startsWith('adv');
    default:
      return (p) => p.startsWith('n');
  }
}

type Ctx = { form: string; readings: string[]; pos?: string; usePos: boolean };

/** 2 = reading valid for this form, 1 = entry has the reading (other form / search-only), 0 = no. */
function readingScore(s: StoredEntry, ctx: Ctx): number {
  if (!ctx.readings.length) return 0;
  const ki = s.e[1].indexOf(ctx.form);
  for (const k of s.e[2]) {
    if (!ctx.readings.includes(toHiragana(kanaText(k)))) continue;
    if (typeof k === 'string' || ki < 0 || k.indexOf(ki, 1) > 0) return 2;
  }
  return s.r.some((r) => ctx.readings.includes(r)) ? 1 : 0;
}

function rank(hits: StoredEntry[], ctx: Ctx): { stored: StoredEntry; reading: number }[] {
  const rule = ctx.usePos ? posRule(ctx.pos) : null;
  const kanaForm = !hasKanji(ctx.form);
  const scored = hits.map((s, i) => {
    const e = s.e;
    const reading = readingScore(s, ctx);
    const common = e[4] & 1;
    const pos = rule && e[3].some(([p]) => p.some(rule)) ? 1 : 0;
    // Written as tapped: for kanji, is it the entry's main spelling? Then a frequency proxy: the
    // number of senses (付く has 14, 点く 2), plus, for kana, senses usually written in kana
    // (居る: 4 "uk" senses beats 入る and 要る) and kana-only entries.
    const primary = kanaForm ? 0 : e[1][0] === ctx.form ? 1 : 0;
    let weight = e[3].length;
    if (kanaForm) weight += e[1].length === 0 ? e[3].length : e[3].filter((x) => x[2]?.includes('uk')).length;
    return { stored: s, reading, key: [reading, common, pos, primary, weight], i };
  });
  scored.sort((a, b) => {
    for (let j = 0; j < a.key.length; j++) if (a.key[j] !== b.key[j]) return b.key[j] - a.key[j];
    return a.i - b.i;
  });
  return scored;
}

/* ---------- queries ---------- */

async function queryForms(db: DictDB, forms: string[], chars: string[] = []) {
  const tx = db.transaction(['entries', 'kanji', 'meta']);
  const kIdx = tx.objectStore('entries').index('k');
  const rIdx = tx.objectStore('entries').index('r');
  const status = tx.objectStore('meta').get('status');
  const kanji = Promise.all(chars.map((c) => tx.objectStore('kanji').get(c)));
  const found = await Promise.all(
    forms.map(async (f) => {
      const [a, b] = await Promise.all([kIdx.getAll(f), rIdx.getAll(toHiragana(f))]);
      const seen = new Set<number>();
      const hits = [...a, ...b].filter((s) => !seen.has(s.id) && seen.add(s.id));
      return [f, hits] as const;
    }),
  );
  const [st, kj] = await Promise.all([status, kanji]);
  return {
    installed: !!st,
    hits: new Map(found),
    kanji: new Map(chars.map((c, i) => [c, kj[i]] as const)),
  };
}

/* ---------- lookup ---------- */

/**
 * Order: compound across following content tokens (図書+館 → 図書館), base form with a reading
 * consistent with the token, base form alone, surface form, longest dictionary prefix starting at the
 * tapped token (across following tokens), then per-kanji fallback from KANJIDIC.
 */
export async function lookup(tokens: Token[], index: number): Promise<LookupResult> {
  const tok = tokens[index];
  const surface = tok?.s ?? '';
  const res: LookupResult = { surface, matched: surface, method: 'none', entries: [], kanji: [], consumed: 1 };
  if (!tok) return res;
  const base = baseOf(tok);
  if (base !== surface) res.base = base;
  if (tok.r) res.reading = tok.r;
  else if (isKanaOnly(surface)) res.reading = surface;
  if (tok.note || isBarrier(tok)) return res;

  let db: DictDB;
  try {
    db = await openDictDb();
  } catch {
    return res;
  }

  // Spans over the following tokens: `ends[j]` = length of the concatenation up to token index+j.
  const spanTokens: Token[] = [tok];
  for (let j = index + 1; j < tokens.length; j++) {
    const t = tokens[j];
    if (isBarrier(t)) break;
    if (spanTokens.reduce((n, x) => n + x.s.length, 0) + t.s.length > MAX_SPAN) break;
    spanTokens.push(t);
  }
  const ends: number[] = [];
  let acc = '';
  for (const t of spanTokens) ends.push((acc += t.s).length);
  const span = acc;

  // Compounds: whole following tokens, not running into grammar tokens (今日+は ≠ 今日は).
  const compounds: { form: string; consumed: number; reading?: string }[] = [];
  if (!COMPOUND_STOP.has(posMajor(tok))) {
    let reading: string | undefined = readingOf(tok);
    for (let j = 1; j < spanTokens.length; j++) {
      const t = spanTokens[j];
      if (COMPOUND_STOP.has(posMajor(t))) break;
      const r = readingOf(t);
      reading = reading !== undefined && r !== undefined ? reading + r : undefined;
      compounds.push({ form: span.slice(0, ends[j]), consumed: j + 1, reading });
    }
    compounds.reverse(); // longest first
  }

  const baseReadings = deriveBaseReadings(surface, tok.r, base);
  const surfaceReadings = readingOf(tok) ? [readingOf(tok)!] : [];
  const forms = [...new Set([base, surface, ...compounds.map((c) => c.form)])];
  const q = await queryForms(db, forms, kanjiChars(span));
  if (!q.installed) return res;

  const finish = (method: LookupMethod, matched: string, hits: StoredEntry[], ctx: Ctx, consumed = 1) => {
    res.method = method;
    res.matched = matched;
    res.consumed = consumed;
    res.entries = rank(hits, ctx)
      .slice(0, MAX_ENTRIES)
      .map((x) => decodeEntry(x.stored.e));
    if (method === 'longest') delete res.base;
  };
  const kanjiFor = (s: string) => kanjiChars(s).map((c) => q.kanji.get(c)).filter((k): k is KanjiInfo => !!k);

  let done = false;
  for (const c of compounds) {
    const hits = q.hits.get(c.form)!;
    if (hits.length) {
      finish('longest', c.form, hits, { form: c.form, readings: c.reading ? [c.reading] : [], usePos: false }, c.consumed);
      done = true;
      break;
    }
  }
  if (!done) {
    const baseHits = q.hits.get(base)!;
    const surfaceHits = q.hits.get(surface)!;
    if (baseHits.length) {
      const ctx: Ctx = { form: base, readings: baseReadings, pos: tok.pos, usePos: true };
      const top = rank(baseHits, ctx)[0];
      finish(top.reading > 0 ? 'base+reading' : 'base', base, baseHits, ctx);
      done = true;
    } else if (surfaceHits.length) {
      finish('surface', surface, surfaceHits, { form: surface, readings: surfaceReadings, pos: tok.pos, usePos: true });
      done = true;
    }
  }
  if (!done) {
    // Longest prefix of the span (any length >= 2, may end inside a token), longest first.
    const tried = new Set(forms);
    const chars = Array.from(span);
    const prefixes: string[] = [];
    for (let n = chars.length; n >= MIN_PREFIX; n--) {
      const p = chars.slice(0, n).join('');
      // A short kana prefix inside the tapped word is noise (とんと → とん "ton", いた事 → いた "board").
      if (p.length < surface.length && !hasKanji(p) && n < 3) continue;
      if (!tried.has(p)) prefixes.push(p);
    }
    if (prefixes.length) {
      const q2 = await queryForms(db, prefixes);
      for (const p of prefixes) {
        const hits = q2.hits.get(p)!;
        if (!hits.length) continue;
        const end = ends.indexOf(p.length);
        finish('longest', p, hits, { form: p, readings: [], usePos: false }, end >= 0 ? end + 1 : 1);
        done = true;
        break;
      }
    }
  }

  res.kanji = kanjiFor(res.matched.length > surface.length ? res.matched : surface);
  if (!done && res.kanji.length) res.method = 'kanji';
  return res;
}

export async function lookupKanji(chars: string): Promise<KanjiInfo[]> {
  const list = kanjiChars(chars);
  if (!list.length) return [];
  try {
    const db = await openDictDb();
    const tx = db.transaction('kanji');
    const got = await Promise.all(list.map((c) => tx.store.get(c)));
    return got.filter((k): k is KanjiInfo => !!k);
  } catch {
    return [];
  }
}

/** JMdict tag descriptions (e.g. "v5k-s" -> "Godan verb - Iku/Yuku special class"); {} if not installed. */
export async function dictTagLabels(): Promise<Record<string, string>> {
  try {
    const db = await openDictDb();
    return ((await db.get('meta', 'tags')) as Record<string, string> | undefined) ?? {};
  } catch {
    return {};
  }
}
