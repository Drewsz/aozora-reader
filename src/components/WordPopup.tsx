// Dictionary popup content for a tapped token (rendered inside a BottomSheet by the Reader).
import { useEffect, useMemo, useState } from 'react';
import { dictStatus } from '../lib/dict/load';
import { lookup as realLookup, lookupKanji } from '../lib/dict/lookup';
import { hrefFor } from '../lib/router';
import type { DictEntry, DictStatus, KanjiInfo, LookupResult, Token } from '../types';
import { correctionKey, type Corrections } from './RubyText';

/* ---------------- Labels ---------------- */

const KUROMOJI_POS: Record<string, string> = {
  名詞: 'noun',
  動詞: 'verb',
  形容詞: 'i-adjective',
  副詞: 'adverb',
  連体詞: 'pre-noun adjectival',
  接続詞: 'conjunction',
  感動詞: 'interjection',
  接頭詞: 'prefix',
  助詞: 'particle',
  助動詞: 'auxiliary verb',
  記号: 'symbol',
  フィラー: 'filler',
  その他: 'other',
};

const KUROMOJI_DETAIL: Record<string, string> = {
  // nouns
  固有名詞: 'proper',
  代名詞: 'pronoun',
  数: 'numeral',
  副詞可能: 'adverbial',
  サ変接続: 'takes する',
  形容動詞語幹: 'na-adjective stem',
  ナイ形容詞語幹: 'ない-adjective stem',
  非自立: 'dependent',
  接尾: 'suffix',
  // particles
  格助詞: 'case marker',
  係助詞: 'binding / topic',
  副助詞: 'adverbial',
  接続助詞: 'conjunctive',
  終助詞: 'sentence-ending',
  連体化: 'attributive',
  並立助詞: 'parallel marker',
  副詞化: 'adverbializer',
  間投助詞: 'interjectory',
  '副助詞／並立助詞／終助詞': 'adverbial / parallel / sentence-ending',
  // verbs, adjectives
  自立: '',
  // symbols
  句点: 'full stop',
  読点: 'comma',
  括弧開: 'opening bracket',
  括弧閉: 'closing bracket',
  空白: 'space',
};

/** Short English label for a kuromoji "pos,pos_detail_1" tag, e.g. "助詞,格助詞" → "particle (case marker)". */
export function posLabel(pos?: string): string {
  if (!pos) return '';
  const [main, detail] = pos.split(',');
  const m = KUROMOJI_POS[main] ?? main;
  if (!detail || detail === '*' || detail === '一般') return m;
  if (main === '動詞' && detail === '非自立') return 'auxiliary verb (subsidiary)';
  if (main === '名詞' && detail === '固有名詞') return 'proper noun';
  if (main === '名詞' && detail === '代名詞') return 'pronoun';
  if (main === '名詞' && detail === '形容動詞語幹') return 'na-adjective';
  const d = KUROMOJI_DETAIL[detail];
  if (d === '') return m;
  return `${m} (${d ?? detail})`;
}

const PARTICLE_MEANING: Record<string, string> = {
  は: 'topic marker',
  が: 'subject marker; “but” between clauses',
  を: 'direct object marker',
  に: 'target, destination, time, indirect object',
  へ: 'direction (“to, toward”)',
  で: 'place of action; means (“by, with”)',
  と: '“and”, “with”; quotation',
  から: '“from”; “because”',
  まで: '“until, as far as”',
  より: '“than”; “from”',
  の: 'possessive / attributive (“of, ’s”); nominalizer',
  も: '“also, too”; “even”',
  や: '“and” (non-exhaustive list)',
  か: 'question marker; “or”',
  ね: 'seeks agreement (“isn’t it?”)',
  よ: 'emphasis, informing',
  な: 'prohibition (“don’t”); exclamation',
  て: 'connective (te-form)',
  で_接続助詞: 'connective (te-form)',
  ば: 'conditional (“if, when”)',
  ながら: '“while”; “although”',
  けれど: '“but, although”',
  けれども: '“but, although”',
  けど: '“but, although”',
  のに: '“although, despite”',
  ので: '“because, so”',
  し: '“and” (listing reasons)',
  だけ: '“only, just”',
  しか: '“only” (with a negative)',
  ばかり: '“only, nothing but”; “about”',
  ほど: '“to the extent of”; “about”',
  くらい: '“about, approximately”',
  ぐらい: '“about, approximately”',
  など: '“and so on, etc.”',
  こそ: 'emphasis (“precisely”)',
  さえ: '“even”',
  でも: '“even”; “or something”',
  って: 'quotation (colloquial)',
  ぞ: 'strong emphasis',
  ぜ: 'emphasis (casual)',
  わ: 'emphasis / feminine',
  さ: 'emphasis (casual)',
  たり: 'listing actions (“and”)',
  つつ: '“while”',
  ども: '“though” (literary)',
  ど: '“though” (literary)',
  かな: '“I wonder”',
  かしら: '“I wonder”',
};

const AUX_MEANING: Record<string, string> = {
  た: 'past / completed',
  だ: 'copula (“is”); past after some verbs',
  です: 'polite copula',
  ます: 'polite',
  ない: 'negative',
  ぬ: 'negative (literary)',
  ん: 'negative (colloquial)',
  ず: 'negative (literary)',
  れる: 'passive / potential / honorific',
  られる: 'passive / potential / honorific',
  せる: 'causative',
  させる: 'causative',
  たい: '“want to”',
  たがる: '“seem to want to”',
  う: 'volitional (“let’s”) / conjecture',
  よう: 'volitional / “seems like”',
  まい: 'negative volitional / negative conjecture',
  らしい: '“seems, apparently”',
  そうだ: '“looks like”; hearsay',
  ようだ: '“seems, like”',
  べし: '“should, must” (classical)',
  べき: '“should, must”',
  なり: 'copula / hearsay (classical)',
  たり: 'completion / copula (classical)',
  けり: 'past, realisation (classical)',
  き: 'past (classical)',
  む: 'conjecture / volition (classical)',
  り: 'perfect / continuing (classical)',
  つ: 'completion (classical)',
  じ: 'negative conjecture (classical)',
  まじ: 'negative conjecture (classical)',
  ごとし: '“like, as” (classical)',
  しむ: 'causative (classical)',
  す: 'causative / honorific (classical)',
  ござる: 'polite “be” (archaic)',
};

/** One-line grammar label for particles / auxiliaries, or null for content words. */
export function grammarLabel(t: Token): { label: string; meaning?: string } | null {
  const pos = t.pos ?? '';
  if (pos.startsWith('助詞')) {
    const detail = pos.split(',')[1];
    const meaning =
      (detail === '接続助詞' && PARTICLE_MEANING[`${t.s}_接続助詞`]) ||
      PARTICLE_MEANING[t.b ?? t.s] ||
      PARTICLE_MEANING[t.s];
    return { label: posLabel(pos), meaning: meaning || undefined };
  }
  if (pos.startsWith('助動詞')) {
    const meaning = AUX_MEANING[t.b ?? t.s] ?? AUX_MEANING[t.s];
    return { label: 'auxiliary verb', meaning };
  }
  return null;
}

const JM_POS: Record<string, string> = {
  n: 'noun',
  'n-adv': 'adverbial noun',
  'n-t': 'temporal noun',
  'n-pr': 'proper noun',
  'n-pref': 'noun (prefix)',
  'n-suf': 'noun (suffix)',
  pn: 'pronoun',
  num: 'numeric',
  ctr: 'counter',
  'adj-i': 'i-adjective',
  'adj-ix': 'i-adjective (よい/いい)',
  'adj-na': 'na-adjective',
  'adj-no': 'no-adjective',
  'adj-pn': 'pre-noun adjectival',
  'adj-t': 'taru-adjective',
  'adj-f': 'prenominal',
  'adj-ku': 'ku-adjective (archaic)',
  'adj-shiku': 'shiku-adjective (archaic)',
  'adj-nari': 'nari-adjective (archaic)',
  'adj-kari': 'kari-adjective (archaic)',
  adv: 'adverb',
  'adv-to': 'adverb (taking と)',
  aux: 'auxiliary',
  'aux-v': 'auxiliary verb',
  'aux-adj': 'auxiliary adjective',
  conj: 'conjunction',
  cop: 'copula',
  'cop-da': 'copula',
  exp: 'expression',
  int: 'interjection',
  pref: 'prefix',
  suf: 'suffix',
  prt: 'particle',
  unc: 'unclassified',
  v1: 'Ichidan verb',
  'v1-s': 'Ichidan verb (くれる)',
  'v5k-s': 'Godan verb (行く)',
  'v5r-i': 'Godan verb (irregular)',
  'v5aru': 'Godan verb (-aru)',
  'v5u-s': 'Godan verb (special)',
  vk: 'kuru verb',
  vs: 'suru verb',
  'vs-i': 'suru verb',
  'vs-s': 'suru verb (special)',
  'vs-c': 'su verb (archaic)',
  vz: 'zuru verb',
  vn: 'nu verb (irregular)',
  vr: 'ru verb (irregular)',
  vt: 'transitive',
  vi: 'intransitive',
  'v-unspec': 'verb',
};

/** Short English label for a JMdict part-of-speech code; unknown codes are returned as-is. */
export function jmPosLabel(code: string): string {
  if (JM_POS[code]) return JM_POS[code];
  if (/^v5/.test(code)) return 'Godan verb';
  if (/^v2/.test(code)) return 'Nidan verb (archaic)';
  if (/^v4/.test(code)) return 'Yodan verb (archaic)';
  return code;
}

const JM_MISC: Record<string, string> = {
  uk: 'usually kana',
  arch: 'archaic',
  obs: 'obsolete',
  dated: 'dated',
  hist: 'historical',
  rare: 'rare',
  obsc: 'obscure',
  hon: 'honorific',
  hum: 'humble',
  pol: 'polite',
  form: 'formal',
  col: 'colloquial',
  sl: 'slang',
  vulg: 'vulgar',
  derog: 'derogatory',
  sens: 'sensitive',
  abbr: 'abbreviation',
  poet: 'poetic',
  male: 'male speech',
  fem: 'female speech',
  joc: 'jocular',
  id: 'idiom',
  'on-mim': 'onomatopoeia',
  yoji: 'four-character idiom',
  proverb: 'proverb',
  euph: 'euphemism',
  lit: 'literary',
  chn: 'children’s language',
};

const uniq = (xs: string[]) => [...new Set(xs)];
const posLabels = (codes: string[]) => uniq(codes.map(jmPosLabel));

/* ---------------- Component ---------------- */

export type LookupFn = (tokens: Token[], index: number) => Promise<LookupResult>;

type Props = {
  tokens: Token[];
  index: number;
  corrections: Corrections;
  /** Save (reading) or clear (null) a reading correction for this token. */
  onCorrect?: (key: string, reading: string | null) => void;
  /** Number of tokens covered by the dictionary match (for highlighting). */
  onMatch?: (consumed: number) => void;
  lookupFn?: LookupFn;
};

type State =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'done'; result: LookupResult }
  | { phase: 'error'; message: string; kanji: KanjiInfo[] };

export default function WordPopup({
  tokens,
  index,
  corrections,
  onCorrect,
  onMatch,
  lookupFn = realLookup,
}: Props) {
  const token = tokens[index];
  const grammar = useMemo(() => (token ? grammarLabel(token) : null), [token]);
  const [force, setForce] = useState(false);
  const wantLookup = !!token && !token.note && (!grammar || force);
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [status, setStatus] = useState<DictStatus | null>(null);

  useEffect(() => {
    let alive = true;
    dictStatus().then(
      (s) => alive && setStatus(s),
      () => alive && setStatus(null),
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!wantLookup) {
      setState({ phase: 'idle' });
      onMatch?.(1);
      return;
    }
    let alive = true;
    setState({ phase: 'loading' });
    lookupFn(tokens, index).then(
      (result) => {
        if (!alive) return;
        setState({ phase: 'done', result });
        onMatch?.(Math.max(1, result.consumed || 1));
      },
      async (err: unknown) => {
        let kanji: KanjiInfo[] = [];
        try {
          kanji = await lookupKanji(tokens[index].s);
        } catch {
          /* ignore */
        }
        if (!alive) return;
        setState({
          phase: 'error',
          message: err instanceof Error ? err.message : String(err),
          kanji,
        });
        onMatch?.(1);
      },
    );
    return () => {
      alive = false;
    };
  }, [tokens, index, wantLookup, lookupFn]);

  if (!token) return null;

  const notInstalled = status !== null && !status.installed;
  const result = state.phase === 'done' ? state.result : null;
  const consumed = result ? Math.max(1, result.consumed || 1) : 1;

  // Heading: the word as matched + its reading.
  const word = result?.matched || token.s;
  const ckey = correctionKey(token);
  const corrected = corrections[ckey];
  const tokenReading = corrected ?? token.r;
  let reading: string | undefined;
  if (word === token.s) {
    reading = tokenReading ?? result?.reading;
  } else if (consumed > 1) {
    reading = tokens
      .slice(index, index + consumed)
      .map((t) => corrections[correctionKey(t)] ?? t.r ?? t.s)
      .join('');
  } else {
    reading = result?.entries[0]?.kana[0] ?? tokenReading;
  }
  if (reading === word) reading = undefined;
  const base = result?.base ?? (token.b && token.b !== token.s ? token.b : undefined);
  const showInflection = consumed === 1 && !!base && base !== token.s;
  // The text's own reading, shown next to its marker when the heading shows another form.
  const markerReading = word !== token.s && consumed === 1 ? tokenReading : undefined;

  return (
    <div className="wp" lang="ja">
      <div className="wp-head">
        <div className="wp-word">{word}</div>
        {reading && <div className="wp-reading">{reading}</div>}
        {showInflection && (
          <div className="wp-inflect">
            {token.s} <span aria-label="dictionary form">→</span> {base}
          </div>
        )}
        {consumed === 1 && !token.note && token.r && (
          <ReadingNote
            token={token}
            corrected={corrected}
            onCorrect={onCorrect}
            ckey={ckey}
            shownReading={markerReading}
          />
        )}
      </div>

      {token.note && (
        <div className="wp-section">
          <div className="wp-label">Character note</div>
          <p className="wp-note">{token.note}</p>
        </div>
      )}

      {grammar && !force && (
        <div className="wp-section">
          <p className="wp-grammar">
            <span className="wp-grammar-label">{grammar.label}</span>
            {grammar.meaning && <span className="wp-grammar-meaning"> — {grammar.meaning}</span>}
          </p>
          <button type="button" className="wp-link" onClick={() => setForce(true)}>
            Look up in dictionary
          </button>
        </div>
      )}

      {state.phase === 'loading' && (
        <div className="wp-loading" aria-live="polite">
          <span className="wp-spinner" aria-hidden="true" /> Looking up…
        </div>
      )}

      {state.phase === 'error' && (
        <>
          {notInstalled ? (
            <NotInstalled />
          ) : (
            <p className="wp-error">Lookup failed: {state.message}</p>
          )}
          {state.kanji.length > 0 && <KanjiList kanji={state.kanji} />}
        </>
      )}

      {result && (
        <>
          {result.entries.length > 0 && result.method !== 'kanji' && result.method !== 'none' ? (
            <div className="wp-entries">
              {result.entries.slice(0, 5).map((e) => (
                <Entry key={e.id} entry={e} />
              ))}
            </div>
          ) : (
            <>
              {notInstalled ? (
                <NotInstalled />
              ) : (
                <p className="wp-none">No entry found{token.pos ? ` · ${posLabel(token.pos)}` : ''}</p>
              )}
            </>
          )}
          {result.kanji.length > 0 && (
            <KanjiList
              kanji={result.kanji}
              compact={result.method !== 'kanji' && result.method !== 'none'}
            />
          )}
        </>
      )}
    </div>
  );
}

function NotInstalled() {
  return (
    <p className="wp-none">
      Dictionary not downloaded —{' '}
      <a href={hrefFor({ name: 'settings' })} className="wp-link">
        open Settings
      </a>
    </p>
  );
}

function ReadingNote({
  token,
  corrected,
  ckey,
  onCorrect,
  shownReading,
}: {
  token: Token;
  corrected?: string;
  ckey: string;
  onCorrect?: (key: string, reading: string | null) => void;
  shownReading?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(corrected ?? token.r ?? '');
  const marker = corrected
    ? 'reading corrected by you'
    : token.fromSource
      ? 'reading from the source text'
      : 'reading is automatic';

  if (editing && onCorrect) {
    const save = () => {
      const v = value.trim();
      onCorrect(ckey, v && v !== token.r ? v : null);
      setEditing(false);
    };
    return (
      <form
        className="wp-edit"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          className="wp-edit-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          lang="ja"
          autoFocus
          aria-label={`Reading of ${token.s}`}
        />
        <button type="submit" className="wp-btn">
          Save
        </button>
        <button type="button" className="wp-btn wp-btn-quiet" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </form>
    );
  }

  return (
    <div className={`wp-marker ${token.fromSource && !corrected ? 'wp-marker-src' : ''}`}>
      {shownReading && <span className="wp-marker-reading">{shownReading} — </span>}
      {marker}
      {onCorrect && (
        <>
          {' · '}
          <button type="button" className="wp-link" onClick={() => setEditing(true)}>
            edit
          </button>
          {corrected && (
            <>
              {' · '}
              <button type="button" className="wp-link" onClick={() => onCorrect(ckey, null)}>
                reset
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Entry({ entry }: { entry: DictEntry }) {
  const [more, setMore] = useState(false);
  const senses = more ? entry.senses : entry.senses.slice(0, 3);
  const firstPos = entry.senses[0]?.pos ?? [];
  const firstKey = posLabels(firstPos).join(', ');
  let prevKey = firstKey;
  return (
    <div className="wp-entry">
      <div className="wp-forms">
        {entry.kanji.length > 0 && <span className="wp-kanji">{entry.kanji.slice(0, 3).join('、')}</span>}
        <span className="wp-kana">{entry.kana.slice(0, 3).join('、')}</span>
        {entry.common && <span className="wp-tag wp-tag-common">common</span>}
      </div>
      {firstKey && <div className="wp-pos">{firstKey}</div>}
      <ol className="wp-senses">
        {senses.map((s, i) => {
          const key = posLabels(s.pos).join(', ');
          const showPos = i > 0 && key && key !== prevKey;
          prevKey = key || prevKey;
          return (
            <li key={i}>
              {showPos && <span className="wp-pos wp-pos-inline">{key} </span>}
              <span lang="en">{s.gloss.join('; ')}</span>
              {s.misc && s.misc.length > 0 && (
                <span className="wp-misc"> {s.misc.map((m) => JM_MISC[m] ?? m).join(', ')}</span>
              )}
              {s.info && s.info.length > 0 && <span className="wp-misc"> ({s.info.join('; ')})</span>}
            </li>
          );
        })}
      </ol>
      {entry.senses.length > 3 && (
        <button type="button" className="wp-link wp-more" onClick={() => setMore((m) => !m)}>
          {more ? 'less' : `more (${entry.senses.length - 3})`}
        </button>
      )}
    </div>
  );
}

function KanjiList({ kanji, compact }: { kanji: KanjiInfo[]; compact?: boolean }) {
  return (
    <div className={`wp-kanjilist ${compact ? 'wp-kanjilist-compact' : ''}`}>
      <div className="wp-label">Kanji</div>
      {kanji.map((k) => (
        <div className="wp-kanji-row" key={k.c}>
          <div className="wp-kanji-char">{k.c}</div>
          <div className="wp-kanji-info">
            <div className="wp-kanji-meanings" lang="en">
              {k.meanings.slice(0, 5).join(', ') || '—'}
            </div>
            <div className="wp-kanji-readings">
              {k.on.length > 0 && <span>{k.on.slice(0, 4).join('、')}</span>}
              {k.on.length > 0 && k.kun.length > 0 && <span className="wp-sep"> · </span>}
              {k.kun.length > 0 && <span>{k.kun.slice(0, 4).join('、')}</span>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
