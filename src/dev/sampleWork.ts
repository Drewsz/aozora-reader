// DEV ONLY: a realistic sample work for exercising the Reader before importing is wired up.
// Loaded by the Reader only when workId === 'dev/sample' and import.meta.env.DEV.
// Text: 夏目漱石「吾輩は猫である」opening sentences (public domain), hand-tokenised.
import { correctedRuby } from '../components/RubyText';
import { saveWork, getWork } from '../lib/storage';
import type { Block, DictEntry, KanjiInfo, LookupResult, Token, Work } from '../types';

export const SAMPLE_ID = 'dev/sample';

const HAS_KANJI = /[㐀-鿿豈-﫿々〆ヶ]/;

/** "surface:reading:pos:base" — reading prefixed with ^ = from the source file. */
function tok(spec: string): Token {
  const [s, rRaw = '', pos = '', b = ''] = spec.split(':');
  const t: Token = { s };
  if (pos) t.pos = pos;
  if (b && b !== s) t.b = b;
  const fromSource = rRaw.startsWith('^');
  const r = fromSource ? rRaw.slice(1) : rRaw;
  if (r && (HAS_KANJI.test(s) || fromSource)) {
    t.r = r;
    t.ruby = fromSource ? [[s, r]] : correctedRuby(s, r);
    if (fromSource) t.fromSource = true;
  }
  return t;
}

const sent = (spec: string): Token[] => spec.split('|').map(tok);

const GAIJI: Token = { s: '※', note: '「木＋世」、第3水準1-85-56' };

const SENTENCES: Token[][] = [
  sent('吾輩:わがはい:名詞,代名詞|は::助詞,係助詞|猫:ねこ:名詞,一般|で::助動詞:だ|ある::助動詞|。::記号,句点'),
  sent('名前:なまえ:名詞,一般|は::助詞,係助詞|まだ::副詞,助詞類接続|無い:ない:形容詞,自立|。::記号,句点'),
  sent(
    'どこ::名詞,代名詞|で::助詞,格助詞|生れ:うまれ:動詞,自立:生れる|た::助動詞|か::助詞,副助詞／並立助詞／終助詞|とんと::副詞,一般|見当:けんとう:名詞,サ変接続|が::助詞,格助詞|つか::動詞,自立:つく|ぬ::助動詞|。::記号,句点',
  ),
  sent(
    '何:なん:名詞,代名詞|で::助詞,格助詞|も::助詞,係助詞|薄暗い:うすぐらい:形容詞,自立|じめじめ::副詞,一般|し::動詞,自立:する|た::助動詞|所:ところ:名詞,非自立|で::助詞,格助詞|ニャーニャー::副詞,一般|泣い:ない:動詞,自立:泣く|て::助詞,接続助詞|い::動詞,非自立:いる|た::助動詞|事:こと:名詞,非自立|だけ::助詞,副助詞|は::助詞,係助詞|記憶:きおく:名詞,サ変接続|し::動詞,自立:する|て::助詞,接続助詞|いる::動詞,非自立|。::記号,句点',
  ),
  sent(
    '吾輩:わがはい:名詞,代名詞|は::助詞,係助詞|ここ::名詞,代名詞|で::助詞,格助詞|始め:はじめ:動詞,自立:始める|て::助詞,接続助詞|人間:にんげん:名詞,一般|という::助詞,格助詞|もの::名詞,非自立|を::助詞,格助詞|見:み:動詞,自立:見る|た::助動詞|。::記号,句点',
  ),
  sent(
    'しかも::接続詞|あと::名詞,一般|で::助詞,格助詞|聞く:きく:動詞,自立|と::助詞,接続助詞|それ::名詞,代名詞|は::助詞,係助詞|書生:しょせい:名詞,一般|という::助詞,格助詞|人間:にんげん:名詞,一般|中:じゅう:名詞,接尾|で::助詞,格助詞|一番:いちばん:名詞,副詞可能|獰悪:^どうあく:名詞,形容動詞語幹|な::助動詞:だ|種族:しゅぞく:名詞,一般|で::助動詞:だ|あっ::助動詞:ある|た::助動詞|そう::名詞,特殊|だ::助動詞|。::記号,句点',
  ),
  sent(
    'この::連体詞|書生:しょせい:名詞,一般|という::助詞,格助詞|の::名詞,非自立|は::助詞,係助詞|時々:ときどき:副詞,一般|我々:われわれ:名詞,代名詞|を::助詞,格助詞|捕え:つかまえ:動詞,自立:捕える|て::助詞,接続助詞|煮:に:動詞,自立:煮る|て::助詞,接続助詞|食う:くう:動詞,自立|という::助詞,格助詞|話:はなし:名詞,一般|で::助動詞:だ|ある::助動詞|。::記号,句点',
  ),
  sent(
    '掌:^てのひら:名詞,一般|の::助詞,連体化|上:うえ:名詞,非自立|で::助詞,格助詞|少し:すこし:副詞,助詞類接続|落ちつい:おちつい:動詞,自立:落ちつく|て::助詞,接続助詞|書生:しょせい:名詞,一般|の::助詞,連体化|顔:かお:名詞,一般|を::助詞,格助詞|見:み:動詞,自立:見る|た::助動詞|の::名詞,非自立|が::助詞,格助詞|いわゆる::連体詞|人間:にんげん:名詞,一般|という::助詞,格助詞|もの::名詞,非自立|の::助詞,連体化|見始:みはじめ:名詞,一般|で::助動詞:だ|あろ::助動詞:ある|う::助動詞|。::記号,句点',
  ),
  [
    ...sent('庭:にわ:名詞,一般|の::助詞,連体化'),
    GAIJI,
    ...sent(
      'が::助詞,格助詞|風:かぜ:名詞,一般|に::助詞,格助詞|揺れ:ゆれ:動詞,自立:揺れる|て::助詞,接続助詞|い::動詞,非自立:いる|た::助動詞|。::記号,句点',
    ),
  ],
  sent(
    '「::記号,括弧開|ニャー::感動詞|、::記号,読点|ニャー::感動詞|」::記号,括弧閉|と::助詞,格助詞|鳴い:ない:動詞,自立:鳴く|て::助詞,接続助詞|み:み:動詞,非自立:みる|た::助動詞|が::助詞,接続助詞|誰:だれ:名詞,代名詞|も::助詞,係助詞|来:こ:動詞,自立:来る|ない::助動詞|。::記号,句点',
  ),
];

const SPACE = tok('　::記号,空白');
const NUMS: [string, string][] = [
  ['一', 'いち'],
  ['二', 'に'],
  ['三', 'さん'],
  ['四', 'し'],
  ['五', 'ご'],
  ['六', 'ろく'],
  ['七', 'しち'],
  ['八', 'はち'],
  ['九', 'く'],
  ['十', 'じゅう'],
];

/** Deterministic pseudo-random sequence. */
function rng(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x / 0x7fffffff;
  };
}

export function buildSample(): { work: Work; blocks: Block[] } {
  const rand = rng(42);
  const blocks: Block[] = [];
  const push = (b: Omit<Block, 'workId' | 'index'>) =>
    blocks.push({ ...b, workId: SAMPLE_ID, index: blocks.length });
  const para = (nSent: number): Token[] => {
    const out: Token[] = [SPACE];
    for (let k = 0; k < nSent; k++) out.push(...SENTENCES[Math.floor(rand() * SENTENCES.length)]);
    return out;
  };

  push({ kind: 'note', tokens: sent('※::記号,一般|本文:ほんぶん:名詞,一般|は::助詞,係助詞|開発用:かいはつよう:名詞,一般|の::助詞,連体化|見本:みほん:名詞,一般|です::助動詞|。::記号,句点') });
  push({ kind: 'blank', tokens: [] });
  for (let c = 0; c < NUMS.length; c++) {
    const [num, numR] = NUMS[c];
    push({ kind: 'heading', level: 2, tokens: [tok(`${num}:${numR}:名詞,数`)] });
    push({ kind: 'blank', tokens: [] });
    for (let p = 0; p < 16; p++) {
      if (c === 1 && p === 3) {
        // one very long paragraph (~2.5k chars)
        push({ kind: 'p', tokens: para(90) });
      } else if (p === 6) {
        push({
          kind: 'heading',
          level: 3,
          tokens: sent(`第:だい:接頭詞,数接続|${num}:${numR}:名詞,数|節:せつ:名詞,接尾|　::記号,空白|猫:ねこ:名詞,一般|の::助詞,連体化|生活:せいかつ:名詞,サ変接続`),
        });
      } else if (p === 10) {
        push({ kind: 'indent', indent: 2, tokens: [...SENTENCES[0], ...SENTENCES[1]] });
        push({ kind: 'indent', indent: 2, tokens: [...SENTENCES[4]] });
      } else {
        push({ kind: 'p', tokens: para(1 + Math.floor(rand() * 5)) });
      }
    }
    push({ kind: 'blank', tokens: [] });
  }

  const charCount = blocks.reduce((n, b) => n + b.tokens.reduce((m, t) => m + t.s.length, 0), 0);
  const work: Work = {
    id: SAMPLE_ID,
    sourceUrl: 'https://www.aozora.gr.jp/cards/000148/files/789_14547.html',
    title: '吾輩は猫である（開発用見本）',
    author: '夏目漱石',
    addedAt: Date.now(),
    openedAt: Date.now(),
    charCount,
    blockCount: blocks.length,
    biblio: [
      '底本：「夏目漱石全集1」ちくま文庫、筑摩書房',
      '　　　1987（昭和62）年9月29日第1刷発行',
      '底本の親本：「筑摩全集類聚版　夏目漱石全集」筑摩書房',
      '　　　1971（昭和46）年4月〜1972（昭和47）年1月',
      '入力：柴田卓治',
      '校正：渡部峰子（一）、おのしげひこ（二〜九）、田尻幹二（十）、高橋真也（十一）',
      '1999年9月17日公開',
      '青空文庫作成ファイル：',
      'このファイルは、インターネットの図書館、青空文庫（https://www.aozora.gr.jp/）で作られました。',
      '（この見本は開発用に一部を繰り返したものです）',
    ].join('\n'),
    position: { block: 0, offset: 0 },
    progress: 0,
  };
  return { work, blocks };
}

/** Save the sample unless an identical one is already stored (keeps its reading position). */
export async function ensureSampleWork(): Promise<void> {
  const { work, blocks } = buildSample();
  const existing = await getWork(SAMPLE_ID);
  if (existing && existing.blockCount === work.blockCount && existing.charCount === work.charCount) return;
  await saveWork(work, blocks);
}

/* ---------- Mock lookup for visual checks (#/read/dev/sample?mockdict) ---------- */

const MOCK: Record<string, DictEntry[]> = {
  吾輩: [
    {
      id: 1,
      kanji: ['吾輩', '我輩'],
      kana: ['わがはい'],
      common: false,
      senses: [{ pos: ['pn'], gloss: ['I', 'me'], misc: ['arch'], info: ['used by men, pompous'] }],
    },
  ],
  猫: [
    {
      id: 2,
      kanji: ['猫'],
      kana: ['ねこ'],
      common: true,
      senses: [
        { pos: ['n'], gloss: ['cat (esp. the domestic cat, Felis catus)'] },
        { pos: ['n'], gloss: ['shamisen'] },
        { pos: ['n'], gloss: ['geisha'] },
        { pos: ['n'], gloss: ['wheelbarrow'], misc: ['abbr'] },
        { pos: ['n'], gloss: ['clay bed-warmer'] },
        { pos: ['n'], gloss: ['bottom', 'submissive partner of a homosexual relationship'], misc: ['col'] },
      ],
    },
  ],
  見る: [
    {
      id: 3,
      kanji: ['見る', '視る', '観る'],
      kana: ['みる'],
      common: true,
      senses: [
        { pos: ['v1', 'vt'], gloss: ['to see', 'to look', 'to watch', 'to view', 'to observe'] },
        { pos: ['v1', 'vt'], gloss: ['to examine', 'to look over', 'to assess', 'to check', 'to judge'] },
        { pos: ['v1', 'vt'], gloss: ['to look after', 'to keep an eye on', 'to take care of'] },
        { pos: ['aux-v', 'v1'], gloss: ['to try (doing)', 'to have a go (at doing)'], misc: ['uk'] },
      ],
    },
  ],
  人間: [
    {
      id: 4,
      kanji: ['人間'],
      kana: ['にんげん'],
      common: true,
      senses: [
        { pos: ['n'], gloss: ['human being', 'person', 'man', 'mankind', 'humankind'] },
        { pos: ['n'], gloss: ['character (of a person)'] },
      ],
    },
    {
      id: 5,
      kanji: ['人間'],
      kana: ['じんかん'],
      senses: [{ pos: ['n'], gloss: ['the world', 'society'], misc: ['arch'] }],
    },
  ],
};

const MOCK_KANJI: Record<string, KanjiInfo> = {
  獰: { c: '獰', on: ['ドウ', 'ネイ'], kun: ['わる.い'], meanings: ['fierce', 'ferocious'] },
  悪: { c: '悪', on: ['アク', 'オ'], kun: ['わる.い', 'あ.し'], meanings: ['bad', 'evil', 'wrong'] },
  猫: { c: '猫', on: ['ビョウ'], kun: ['ねこ'], meanings: ['cat'] },
  人: { c: '人', on: ['ジン', 'ニン'], kun: ['ひと'], meanings: ['person'] },
  間: { c: '間', on: ['カン', 'ケン'], kun: ['あいだ', 'ま'], meanings: ['interval', 'space'] },
  見: { c: '見', on: ['ケン'], kun: ['み.る'], meanings: ['see', 'hopes', 'chances', 'idea'] },
};

/** Stand-in for lib/dict/lookup in the dev sample: a few entries, kanji fallback, 'none' otherwise. */
export async function sampleLookup(tokens: Token[], index: number): Promise<LookupResult> {
  await new Promise((r) => setTimeout(r, 150));
  const t = tokens[index];
  const base = t.b ?? t.s;
  const kanji = [...t.s].map((c) => MOCK_KANJI[c]).filter((k): k is KanjiInfo => !!k);
  // 人間 + という → longest-match demo is not needed; one token each.
  const entries = MOCK[base] ?? MOCK[t.s];
  if (entries) {
    return {
      surface: t.s,
      base: base !== t.s ? base : undefined,
      reading: t.r,
      matched: base,
      method: base !== t.s ? 'base' : 'base+reading',
      entries,
      kanji,
      consumed: 1,
    };
  }
  if (t.s === '書生' && tokens[index + 1]?.s === 'という') {
    return {
      surface: t.s,
      reading: t.r,
      matched: '書生という',
      method: 'longest',
      entries: [
        {
          id: 9,
          kanji: ['書生'],
          kana: ['しょせい'],
          senses: [{ pos: ['n'], gloss: ['student (esp. one living in and doing chores for a household)'] }],
        },
      ],
      kanji: [],
      consumed: 2,
    };
  }
  return {
    surface: t.s,
    reading: t.r,
    matched: t.s,
    method: kanji.length ? 'kanji' : 'none',
    entries: [],
    kanji,
    consumed: 1,
  };
}
