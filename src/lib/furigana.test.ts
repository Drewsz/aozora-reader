import { describe, expect, it } from 'vitest';
import type { Segment, Token } from '../types';
import {
  alignFurigana,
  buildTokens,
  hasKanji,
  katakanaToHiragana,
  segmentsToTokens,
  tokenizeSegments,
  type RawToken,
} from './furigana';

/** Shorthand raw token: surface, reading (katakana), base, pos, pos_detail_1. */
function rt(s: string, reading?: string, base?: string, pos = '名詞', d1 = '一般'): RawToken {
  return { surface_form: s, reading, basic_form: base ?? s, pos, pos_detail_1: d1 };
}

function checkInvariants(segments: Segment[], tokens: Token[]) {
  expect(tokens.map((t) => t.s).join('')).toBe(segments.map((s) => s.text).join(''));
  for (const t of tokens) {
    if (t.ruby) expect(t.ruby.map(([x]) => x).join('')).toBe(t.s);
    if (t.b !== undefined) expect(t.b).not.toBe(t.s);
  }
}

describe('katakanaToHiragana', () => {
  it('converts katakana incl. ヴ, ヰ, ヱ, small kana and iteration marks; leaves ー', () => {
    expect(katakanaToHiragana('カタカナ')).toBe('かたかな');
    expect(katakanaToHiragana('ヴァイオリン')).toBe('ゔぁいおりん');
    expect(katakanaToHiragana('ヰヱヲン')).toBe('ゐゑをん');
    expect(katakanaToHiragana('コーヒー')).toBe('こーひー');
    expect(katakanaToHiragana('ヽヾ')).toBe('ゝゞ');
    expect(katakanaToHiragana('ひらがな漢字ABC')).toBe('ひらがな漢字ABC');
  });
});

describe('hasKanji', () => {
  it('detects kanji, 々 〆 ヶ, ext. A and B, gaiji placeholder', () => {
    expect(hasKanji('漢')).toBe(true);
    expect(hasKanji('々')).toBe(true);
    expect(hasKanji('〆')).toBe(true);
    expect(hasKanji('ヶ')).toBe(true);
    expect(hasKanji('㐀')).toBe(true); // ext. A
    expect(hasKanji('𠮷')).toBe(true); // ext. B (U+20BB7, surrogate pair)
    expect(hasKanji('〓')).toBe(true);
    expect(hasKanji('ひらがな')).toBe(false);
    expect(hasKanji('カタカナー')).toBe(false);
    expect(hasKanji('、。「」ABC123')).toBe(false);
    expect(hasKanji('')).toBe(false);
  });
});

describe('alignFurigana', () => {
  it('食べる', () => expect(alignFurigana('食べる', 'たべる')).toEqual([['食', 'た'], ['べる', '']]));
  it('行った', () => expect(alignFurigana('行った', 'いった')).toEqual([['行', 'い'], ['った', '']]));
  it('お茶', () => expect(alignFurigana('お茶', 'おちゃ')).toEqual([['お', ''], ['茶', 'ちゃ']]));
  it('東京都', () => expect(alignFurigana('東京都', 'とうきょうと')).toEqual([['東京都', 'とうきょうと']]));
  it('引っ越し', () =>
    expect(alignFurigana('引っ越し', 'ひっこし')).toEqual([['引', 'ひ'], ['っ', ''], ['越', 'こ'], ['し', '']]));
  it('取り扱い', () =>
    expect(alignFurigana('取り扱い', 'とりあつかい')).toEqual([['取', 'と'], ['り', ''], ['扱', 'あつか'], ['い', '']]));
  it('々: 人々', () => expect(alignFurigana('人々', 'ひとびと')).toEqual([['人々', 'ひとびと']]));
  it('accepts a katakana reading', () => expect(alignFurigana('食べる', 'タベル')).toEqual([['食', 'た'], ['べる', '']]));
  it('katakana in the surface matches hiragana in the reading', () =>
    expect(alignFurigana('消しゴム', 'けしごむ')).toEqual([['消', 'け'], ['しゴム', '']]));
  it('katakana word: no kanji, no reading', () => expect(alignFurigana('カタカナ', 'かたかな')).toEqual([['カタカナ', '']]));
  it('mismatch falls back to [[surface, reading]]', () =>
    expect(alignFurigana('食べる', 'のむ')).toEqual([['食べる', 'のむ']]));
  it('kana iteration mark in the surface', () =>
    expect(alignFurigana('見ゝる', 'みみる')).toEqual([['見', 'み'], ['ゝる', '']]));
  it('ext. B kanji', () => expect(alignFurigana('𠮷野', 'よしの')).toEqual([['𠮷野', 'よしの']]));
});

describe('buildTokens', () => {
  it('compacts plain tokens: b/r/pos/ruby rules', () => {
    const segs: Segment[] = [{ text: '雨を待っていた。' }];
    const raw = [
      rt('雨', 'アメ'),
      rt('を', 'ヲ', 'を', '助詞', '格助詞'),
      rt('待っ', 'マッ', '待つ', '動詞', '自立'),
      rt('て', 'テ', 'て', '助詞', '接続助詞'),
      rt('い', 'イ', 'いる', '動詞', '非自立'),
      rt('た', 'タ', 'た', '助動詞', '*'),
      rt('。', '。', '。', '記号', '句点'),
    ];
    const tokens = buildTokens(segs, raw);
    expect(tokens).toEqual([
      { s: '雨', r: 'あめ', pos: '名詞,一般', ruby: [['雨', 'あめ']] },
      { s: 'を', pos: '助詞,格助詞' },
      { s: '待っ', b: '待つ', r: 'まっ', pos: '動詞,自立', ruby: [['待', 'ま'], ['っ', '']] },
      { s: 'て', pos: '助詞,接続助詞' },
      { s: 'い', b: 'いる', pos: '動詞,非自立' },
      { s: 'た', pos: '助動詞,*' },
      { s: '。', pos: '記号,句点' },
    ]);
    checkInvariants(segs, tokens);
  });

  it("unknown readings ('*', missing, non-kana) and base '*' give no r/ruby/b", () => {
    const segs: Segment[] = [{ text: '揉ゑ々' }];
    const tokens = buildTokens(segs, [rt('揉', undefined, '*'), rt('ゑ', '*', '*'), rt('々', '々', '々', '記号', '一般')]);
    expect(tokens).toEqual([
      { s: '揉', pos: '名詞,一般' },
      { s: 'ゑ', pos: '名詞,一般' },
      { s: '々', pos: '記号,一般' },
    ]);
  });

  it('source ruby wins over the generated reading for a single token', () => {
    const segs: Segment[] = [{ text: '羅生門', ruby: 'らしょうもん' }, { text: 'が' }];
    const tokens = buildTokens(segs, [rt('羅生門', 'ラショウモン', '羅生門', '名詞', '固有名詞'), rt('が', 'ガ', 'が', '助詞', '格助詞')]);
    expect(tokens[0]).toEqual({
      s: '羅生門',
      r: 'らしょうもん',
      pos: '名詞,固有名詞',
      ruby: [['羅生門', 'らしょうもん']],
      fromSource: true,
    });
    checkInvariants(segs, tokens);
  });

  it('merges tokens that split a ruby segment (羅生 + 門)', () => {
    const segs: Segment[] = [{ text: '羅生門', ruby: 'らしょうもん' }, { text: 'の下' }];
    const tokens = buildTokens(segs, [
      rt('羅生', 'ラショウ'),
      rt('門', 'モン'),
      rt('の', 'ノ', 'の', '助詞', '連体化'),
      rt('下', 'シタ'),
    ]);
    expect(tokens).toEqual([
      { s: '羅生門', r: 'らしょうもん', pos: '名詞,一般', ruby: [['羅生門', 'らしょうもん']], fromSource: true },
      { s: 'の', pos: '助詞,連体化' },
      { s: '下', r: 'した', pos: '名詞,一般', ruby: [['下', 'した']] },
    ]);
    checkInvariants(segs, tokens);
  });

  it('token longer than the ruby segment: 剥(は)げ -> [[剥,は],[げ,""]]', () => {
    const segs: Segment[] = [{ text: '丹塗', ruby: 'にぬり' }, { text: 'の' }, { text: '剥', ruby: 'は' }, { text: 'げた' }];
    const tokens = buildTokens(segs, [
      rt('丹塗', 'ニヌリ'),
      rt('の', 'ノ', 'の', '助詞', '連体化'),
      rt('剥げ', 'ハゲ', '剥げる', '動詞', '自立'),
      rt('た', 'タ', 'た', '助動詞', '*'),
    ]);
    expect(tokens[2]).toEqual({
      s: '剥げ',
      b: '剥げる',
      r: 'はげ',
      pos: '動詞,自立',
      ruby: [['剥', 'は'], ['げ', '']],
      fromSource: true,
    });
    expect(tokens[0].fromSource).toBe(true);
    checkInvariants(segs, tokens);
  });

  it('token containing two ruby segments is kept whole with both readings', () => {
    const segs: Segment[] = [{ text: '東', ruby: 'ひがし' }, { text: '京', ruby: 'みやこ' }];
    const tokens = buildTokens(segs, [rt('東京', 'トウキョウ', '東京', '名詞', '固有名詞')]);
    expect(tokens).toEqual([
      { s: '東京', r: 'ひがしみやこ', pos: '名詞,固有名詞', ruby: [['東', 'ひがし'], ['京', 'みやこ']], fromSource: true },
    ]);
  });

  it('splits a token that straddles a ruby boundary', () => {
    // Ruby on 大川 only; tokeniser gives 大 + 川端.
    const segs: Segment[] = [{ text: '大川', ruby: 'おおかわ' }, { text: '端に' }];
    const tokens = buildTokens(segs, [rt('大', 'ダイ'), rt('川端', 'カワバタ'), rt('に', 'ニ', 'に', '助詞', '格助詞')]);
    expect(tokens.map((t) => t.s)).toEqual(['大川', '端', 'に']);
    expect(tokens[0]).toMatchObject({ r: 'おおかわ', fromSource: true, ruby: [['大川', 'おおかわ']] });
    // 川端 is one kanji run, so the reading of 端 alone is unknown.
    expect(tokens[1]).toEqual({ s: '端', pos: '名詞,一般' });
    checkInvariants(segs, tokens);
  });

  it('straddling split keeps a derivable reading for the uncovered part', () => {
    // Ruby on 書 only; token 書き方: the rest (き方) has kanji -> split into 書 | き方, and き方 keeps
    // its part of the generated alignment [[き,''],[方,かた]].
    const segs: Segment[] = [{ text: '書', ruby: 'か' }, { text: 'き方' }];
    const tokens = buildTokens(segs, [rt('書き方', 'カキカタ')]);
    expect(tokens).toEqual([
      { s: '書', r: 'か', pos: '名詞,一般', ruby: [['書', 'か']], fromSource: true },
      { s: 'き方', r: 'きかた', pos: '名詞,一般', ruby: [['き', ''], ['方', 'かた']] },
    ]);
    checkInvariants(segs, tokens);
  });

  it('note segments become exactly one token each and are not tokenised', () => {
    const segs: Segment[] = [
      { text: '彼は' },
      { text: '※', note: '「てへん＋丑」、第4水準2-12-93' },
      { text: 'を見た' },
      { text: '〓', note: '判読不可', ruby: 'じ' },
    ];
    const calls: string[] = [];
    const fake = (text: string): RawToken[] => {
      calls.push(text);
      return Array.from(text).map((ch) => rt(ch, ch === '彼' ? 'カレ' : ch === '見' ? 'ミ' : undefined));
    };
    const tokens = tokenizeSegments(segs, fake);
    expect(calls).toEqual(['彼は', 'を見た']);
    expect(tokens.map((t) => t.s)).toEqual(['彼', 'は', '※', 'を', '見', 'た', '〓']);
    expect(tokens[2]).toEqual({ s: '※', pos: '記号,外字', note: '「てへん＋丑」、第4水準2-12-93' });
    expect(tokens[6]).toEqual({ s: '〓', pos: '記号,外字', note: '判読不可', r: 'じ', ruby: [['〓', 'じ']], fromSource: true });
    checkInvariants(segs, tokens);
  });

  it('a raw token spanning a note position is cut there', () => {
    const segs: Segment[] = [{ text: '食' }, { text: '※', note: 'x' }, { text: 'べる' }];
    const tokens = buildTokens(segs, [rt('食べる', 'タベル', '食べる', '動詞', '自立')]);
    expect(tokens.map((t) => t.s)).toEqual(['食', '※', 'べる']);
    expect(tokens[0]).toEqual({ s: '食', r: 'た', pos: '動詞,自立', ruby: [['食', 'た']] });
    expect(tokens[2]).toEqual({ s: 'べる', pos: '動詞,自立' });
    checkInvariants(segs, tokens);
  });

  it('text not covered by raw tokens survives as plain tokens', () => {
    const segs: Segment[] = [{ text: 'あいう漢字えお' }];
    const tokens = buildTokens(segs, [rt('あい', 'アイ'), rt('漢字', 'カンジ'), rt('XX')]);
    expect(tokens.map((t) => t.s)).toEqual(['あい', 'う', '漢字', 'えお']);
    expect(tokens[1]).toEqual({ s: 'う' });
    checkInvariants(segs, tokens);
  });

  it('empty input', () => {
    expect(buildTokens([], [])).toEqual([]);
    expect(tokenizeSegments([{ text: '' }], () => [])).toEqual([]);
  });

  it('segmentsToTokens fallback keeps text and source ruby', () => {
    const segs: Segment[] = [{ text: '羅生門', ruby: 'らしょうもん' }, { text: 'の' }, { text: '※', note: 'n' }];
    const tokens = segmentsToTokens(segs);
    checkInvariants(segs, tokens);
    expect(tokens[0].fromSource).toBe(true);
    expect(tokens[2].note).toBe('n');
  });
});
