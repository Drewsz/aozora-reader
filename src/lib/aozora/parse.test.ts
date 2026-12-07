import { describe, expect, it } from 'vitest';
import type { ParsedBlock, ParsedWork } from '../../types';
import { GAIJI_PLACEHOLDER, decodeAozora, gaijiToUnicode, parseAozoraHtml, sniffCharset } from './parse';

// Node built-ins, loaded untyped so @types/node stays out of the app's type program.
const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as { readFileSync(path: string): Uint8Array };
const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd(); // vitest runs from the project root

/** Fixtures are short excerpts of real Aozora files, kept as the original Shift_JIS bytes. */
function fixtureBytes(name: string): ArrayBuffer {
  const b = fs.readFileSync(`${cwd}/tests/fixtures/${name}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}
const load = (name: string): ParsedWork => parseAozoraHtml(decodeAozora(fixtureBytes(name)));

const textOf = (b: ParsedBlock) => b.segments.map((s) => s.text).join('');
const allSegments = (w: ParsedWork) => w.blocks.flatMap((b) => b.segments);

/** Wrap body markup in a minimal Aozora-like document. */
const doc = (main: string, head = '<h1 class="title">題</h1><h2 class="author">著者</h2>') =>
  `<?xml version="1.0" encoding="Shift_JIS"?><html><head><title>著者 題</title></head><body>${head}<div class="main_text">${main}</div></body></html>`;

function expectTidyBlanks(w: ParsedWork) {
  const blocks = w.blocks;
  expect(blocks[0]?.kind).not.toBe('blank');
  expect(blocks.at(-1)?.kind).not.toBe('blank');
  blocks.forEach((b, i) => {
    if (b.kind !== 'blank') return;
    expect(blocks[i - 1].kind).not.toBe('blank');
    expect(blocks[i - 1].kind).not.toBe('heading');
    expect(blocks[i + 1].kind).not.toBe('heading');
  });
}

describe('decodeAozora', () => {
  it('decodes Shift_JIS declared in the XML declaration', () => {
    const bytes = fixtureBytes('hojoki-excerpt.html');
    expect(sniffCharset(new Uint8Array(bytes))).toBe('shift_jis');
    const html = decodeAozora(bytes);
    expect(html).toContain('<h1 class="title">方丈記</h1>');
    expect(html).toContain('行く川のながれは絶えずして');
    expect(html).not.toContain('�');
  });

  it('defaults to Shift_JIS when nothing is declared', () => {
    const raw = new Uint8Array(fixtureBytes('rashomon-excerpt.html')).slice();
    // Blank out both declarations (ASCII) in place: encoding="Shift_JIS" and charset=Shift_JIS.
    const ascii = Array.from(raw.subarray(0, 1024), (c) => String.fromCharCode(c)).join('');
    for (const m of ascii.matchAll(/Shift_JIS/g)) raw.fill(0x20, m.index, m.index + m[0].length);
    expect(Array.from(raw.subarray(0, 1024), (c) => String.fromCharCode(c)).join('')).not.toMatch(/shift_jis/i);
    expect(sniffCharset(raw)).toBe('shift_jis');
    expect(decodeAozora(raw)).toContain('羅生門');
  });

  it('honours a UTF-8 declaration and a BOM', () => {
    const html = '<?xml version="1.0" encoding="UTF-8"?><html><body><h1 class="title">吾輩は猫である</h1></body></html>';
    const utf8 = new TextEncoder().encode(html);
    expect(sniffCharset(utf8)).toBe('utf-8');
    expect(decodeAozora(utf8.buffer as ArrayBuffer)).toBe(html);

    const meta = new TextEncoder().encode('<html><head><meta charset="utf-8"></head><body>猫</body></html>');
    expect(decodeAozora(meta)).toContain('猫');

    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('<p>猫</p>')]);
    expect(decodeAozora(bom)).toBe('<p>猫</p>');
  });

  it('falls back to Shift_JIS for unknown or odd labels', () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(sniffCharset(enc('<?xml version="1.0" encoding="cp932"?>'))).toBe('shift_jis');
    expect(sniffCharset(enc('<?xml version="1.0" encoding="windows-31j"?>'))).toBe('shift_jis');
    expect(sniffCharset(enc('<meta http-equiv="Content-Type" content="text/html;charset=UTF-16" />'))).toBe('shift_jis');
  });
});

describe('parseAozoraHtml: 方丈記 (classical, 』 paragraph marks, text gaiji)', () => {
  const w = load('hojoki-excerpt.html');

  it('extracts title and author', () => {
    expect(w.title).toBe('方丈記');
    expect(w.author).toBe('鴨長明');
    expect(w.translator).toBeUndefined();
  });

  it('splits the single huge line at 』 and drops the marker', () => {
    expect(w.blocks.map((b) => b.kind)).toEqual(['p', 'p', 'p', 'p', 'indent']);
    expect(textOf(w.blocks[0]).startsWith('行く川のながれは絶えずして、しかも本の水にあらず。')).toBe(true);
    expect(textOf(w.blocks[0]).endsWith('消えずといへども、ゆふべを待つことなし。')).toBe(true);
    expect(textOf(w.blocks[1]).startsWith('およそ物の心を知れりしよりこのかた')).toBe(true);
    expect(textOf(w.blocks[3]).endsWith('外山の庵にしてこれをしるす。')).toBe(true);
    expect(w.blocks.some((b) => textOf(b).includes('』'))).toBe(false);
  });

  it('keeps editorial parentheses as text', () => {
    expect(textOf(w.blocks[0])).toContain('或はこぞ破れ（やけイ）てことしは造り');
  });

  it('turns ※［＃…］ into one gaiji segment and removes the ※', () => {
    const segs = w.blocks[2].segments;
    const i = segs.findIndex((s) => s.note);
    expect(segs[i]).toEqual({ text: GAIJI_PLACEHOLDER, note: '「穀」の「禾」に代えて「釆」、544-14' });
    expect(segs[i - 1].text.endsWith('大水などよからぬ事どもうちつゞきて、五')).toBe(true);
    expect(segs[i + 1].text.startsWith('ことごとくみのらず。')).toBe(true);
    expect(allSegments(w).some((s) => s.text.includes('※') || s.text.includes('［＃'))).toBe(false);
  });

  it('marks the jisage_1 poem as an indented block', () => {
    const last = w.blocks.at(-1)!;
    expect(last).toMatchObject({ kind: 'indent', indent: 1 });
    expect(textOf(last)).toBe('「月かげは入る山の端もつらかりきたえぬひかりをみるよしもがな」。');
  });

  it('extracts the bibliographic block as plain text lines', () => {
    const lines = w.biblio.split('\n');
    expect(lines[0]).toBe('底本：「國文大觀　日記草子部」明文社');
    expect(lines[1]).toBe('　　　1906（明治39）年1月30日初版発行');
    expect(w.biblio).toContain('日本文学等テキストファイル（http://www.let.osaka-u.ac.jp/~okajima/bungaku.htm）で公開されたもの');
    expect(w.biblio).toContain('入力：岡島昭浩');
    expect(w.biblio).toContain('2004年6月22日作成');
    // notation notes follow, list items one per line, the gaiji table as a line
    expect(w.biblio).toContain('●表記について\nこのファイルは W3C 勧告 XHTML1.1 にそった形式で作成されています。\n［＃…］は、入力者による注を表す記号です。');
    expect(w.biblio).toContain('「穀」の「禾」に代えて「釆」 544-14');
    expect(w.biblio).not.toMatch(/[<>]/);
    expect(w.biblio).not.toMatch(/\n\n\n/);
    expect(w.biblio).toBe(w.biblio.trim());
  });
});

describe('parseAozoraHtml: 羅生門 (ruby, gaiji image inside ruby)', () => {
  const w = load('rashomon-excerpt.html');

  it('extracts title and author from div.metadata', () => {
    expect(w.title).toBe('羅生門');
    expect(w.author).toBe('芥川龍之介');
  });

  it('turns <ruby> into segments with source readings and merges plain text', () => {
    expect(w.blocks[0].kind).toBe('p');
    expect(w.blocks[0].segments).toEqual([
      { text: '　ある日の暮方の事である。一人の' },
      { text: '下人', ruby: 'げにん' },
      { text: 'が、' },
      { text: '羅生門', ruby: 'らしょうもん' },
      { text: 'の下で雨やみを待っていた。' },
    ]);
  });

  it('maps a JIS X 0213 gaiji image to its character, keeping the description and the ruby', () => {
    const g = allSegments(w).filter((s) => s.note);
    expect(g[0]).toEqual({ text: '扭', ruby: 'ね', note: '「てへん＋丑」、第4水準2-12-93' });
  });

  it('keeps short dialogue lines and the right-aligned date as paragraphs', () => {
    expect(w.blocks.map(textOf)).toContain('「おのれ、どこへ行く。」');
    expect(w.blocks.at(-1)).toEqual({ kind: 'p', segments: [{ text: '（大正四年九月）' }] });
    expectTidyBlanks(w);
  });

  it('strips the library-card links and scripts from the biblio', () => {
    expect(w.biblio.startsWith('底本：「芥川龍之介全集1」ちくま文庫、筑摩書房')).toBe(true);
    expect(w.biblio).toContain('2022年7月16日修正');
    expect(w.biblio).not.toContain('図書カード');
    expect(w.biblio).not.toContain('goLibCard');
  });
});

describe('parseAozoraHtml: こころ (headings, jisage, notes)', () => {
  const w = load('kokoro-excerpt.html');

  it('extracts headings with level and indent', () => {
    expect(w.title).toBe('こころ');
    expect(w.author).toBe('夏目漱石');
    expect(w.blocks[0]).toEqual({ kind: 'heading', level: 1, indent: 2, segments: [{ text: '上　先生と私' }] });
    expect(w.blocks[1]).toEqual({ kind: 'heading', level: 2, indent: 5, segments: [{ text: '一' }] });
    expect(w.blocks[2].kind).toBe('p');
    expect(w.blocks[2].segments[0]).toEqual({ text: '　' });
    expect(w.blocks[2].segments[1]).toEqual({ text: '私', ruby: 'わたくし' });
    const headings = w.blocks.filter((b) => b.kind === 'heading').map(textOf);
    expect(headings).toEqual(['上　先生と私', '一', '二', '中　両親と私', '一']);
  });

  it('collapses blank runs and drops blanks around headings (the 改ページ note leaves no trace)', () => {
    expectTidyBlanks(w);
    expect(w.blocks.filter((b) => b.kind === 'blank')).toHaveLength(0);
    const i = w.blocks.findIndex((b) => textOf(b) === '中　両親と私');
    expect(textOf(w.blocks[i - 1]).endsWith('果敢ないものに観じた。')).toBe(true);
  });

  it('drops editorial correction notes without a ※', () => {
    const b = w.blocks.find((x) => textOf(x).includes('私に固より異議'))!;
    expect(b).toBeDefined();
    const j = b.segments.findIndex((s) => s.text.endsWith('私に'));
    expect(b.segments[j + 1]).toEqual({ text: '固', ruby: 'もと' });
    expect(allSegments(w).some((s) => s.text.includes('［＃') || s.text.includes('底本では'))).toBe(false);
  });

  it('keeps a gaiji mixed with normal text inside one ruby base as a single segment', () => {
    expect(allSegments(w).find((s) => s.note)).toEqual({
      text: '愷歌',
      ruby: 'がいか',
      note: '「りっしんべん＋豈」、第3水準1-84-59',
    });
  });
});

describe('parseAozoraHtml: 赤いくつ (translator, illustrations)', () => {
  const w = load('akaikutsu-excerpt.html');

  it('extracts the translator without the 訳 suffix and ignores the original title', () => {
    expect(w.title).toBe('赤いくつ');
    expect(w.author).toBe('ハンス・クリスティアン・アンデルセン　Hans Christian Andersen');
    expect(w.translator).toBe('楠山正雄');
  });

  it('skips illustrations', () => {
    expect(w.blocks).toHaveLength(2);
    expect(textOf(w.blocks[0]).startsWith('　あるところに、ちいさい女の子がいました。')).toBe(true);
    expect(w.blocks[0].segments).toContainEqual({ text: '甲', ruby: 'こう' });
  });
});

describe('parseAozoraHtml: synthetic edge cases', () => {
  it('one block per <br/> line, collapsing blank runs and dropping leading/trailing blanks', () => {
    const w = parseAozoraHtml(doc('<br /><br />\n一行目<br />\n<br /><br /><br />\n二行目<br />　<br />三行目<br /><br />'));
    expect(w.blocks.map((b) => [b.kind, textOf(b)])).toEqual([
      ['p', '一行目'],
      ['blank', ''],
      ['p', '二行目'],
      ['blank', ''],
      ['p', '三行目'],
    ]);
  });

  it('handles ruby without <rb>, emphasis, links and merges plain runs', () => {
    const w = parseAozoraHtml(
      doc('<ruby>漢字<rp>（</rp><rt>かんじ</rt><rp>）</rp></ruby>を<em class="sesame_dot">強調</em>して<a href="x.html">リンク</a>も。<br />'),
    );
    expect(w.blocks[0].segments).toEqual([{ text: '漢字', ruby: 'かんじ' }, { text: 'を強調してリンクも。' }]);
  });

  it('maps text-form gaiji via U+ codes, JIS codes and single-character descriptions', () => {
    const w = parseAozoraHtml(
      doc(
        'あ※［＃「口＋世」、U+5482、12-3］い※［＃「隆」の旧字、123-4］う※［＃小書き片仮名ン、183-7］え［＃「え」に傍点］お［＃ここから２字下げ］<br />',
      ),
    );
    expect(w.blocks[0].segments).toEqual([
      { text: 'あ' },
      { text: '咂', note: '「口＋世」、U+5482、12-3' },
      { text: 'い' },
      { text: '隆', note: '「隆」の旧字、123-4' },
      { text: 'う' },
      { text: GAIJI_PLACEHOLDER, note: '小書き片仮名ン、183-7' },
      { text: 'えお' },
    ]);
  });

  it('reads gaiji images outside ruby, using the src code', () => {
    const w = parseAozoraHtml(
      doc('木<img src="../../../gaiji/1-84/1-84-77.png" alt="※(「てへん＋劣」、第3水準1-84-77)" class="gaiji" />る<img src="x.png" class="illustration" alt="挿絵" /><br />'),
    );
    expect(w.blocks[0].segments).toEqual([{ text: '木' }, { text: '挘', note: '「てへん＋劣」、第3水準1-84-77' }, { text: 'る' }]);
  });

  it('maps heading classes and margin-left indents', () => {
    const w = parseAozoraHtml(
      doc(
        '<h5 class="ko-midashi"><a class="midashi_anchor" id="m1">小見出し</a></h5><br />' +
          '<div class="burasage" style="margin-left: 3em; text-indent: -1em;">ぶら下げ<br />二行目<br /></div>' +
          '<h3 class="o-midashi">大</h3><h4 class="naka-midashi">中</h4>' +
          '<div class="chitsuki_1" style="text-align:right; margin-right: 1em">地付き</div>',
      ),
    );
    expect(w.blocks).toEqual([
      { kind: 'heading', level: 3, segments: [{ text: '小見出し' }] },
      { kind: 'indent', indent: 3, segments: [{ text: 'ぶら下げ' }] },
      { kind: 'indent', indent: 3, segments: [{ text: '二行目' }] },
      { kind: 'heading', level: 1, segments: [{ text: '大' }] },
      { kind: 'heading', level: 2, segments: [{ text: '中' }] },
      { kind: 'p', segments: [{ text: '地付き' }] },
    ]);
  });

  it('does not split at 』 when the text also uses 『', () => {
    const w = parseAozoraHtml(doc('彼は『こころ』と『それから』を読んだ。<br />「そうか』」<br />'));
    expect(w.blocks.map(textOf)).toEqual(['彼は『こころ』と『それから』を読んだ。', '「そうか』」']);
  });

  it('strips scripts, styles and hidden elements from the body', () => {
    const w = parseAozoraHtml(
      doc('<script>var x = "悪";</script><style>.a{}</style><div style="display:none">目次</div>本文<br />'),
    );
    expect(w.blocks).toEqual([{ kind: 'p', segments: [{ text: '本文' }] }]);
  });

  it('falls back to DC meta and <title> when the headings are missing', () => {
    const w1 = parseAozoraHtml(
      '<html><head><title>鴨長明 方丈記</title><meta name="DC.Creator" content="鴨長明" /><meta name="DC.Title" content="方丈記" /></head><body><div class="main_text">本文<br /></div></body></html>',
    );
    expect([w1.title, w1.author]).toEqual(['方丈記', '鴨長明']);
    const w2 = parseAozoraHtml('<html><head><title>夏目漱石 こころ</title></head><body><div class="main_text">本文</div></body></html>');
    expect([w2.title, w2.author]).toEqual(['こころ', '夏目漱石']);
    expect(w2.blocks).toEqual([{ kind: 'p', segments: [{ text: '本文' }] }]);
  });

  it('appends a subtitle to the title', () => {
    const w = parseAozoraHtml(doc('本文<br />', '<h1 class="title">源氏物語</h1><h2 class="subtitle">桐壺</h2><h2 class="author">紫式部</h2>'));
    expect(w.title).toBe('源氏物語　桐壺');
  });
});

describe('gaijiToUnicode', () => {
  it.each([
    ['「てへん＋丑」、第4水準2-12-93', '扭'],
    ['「目＋匡」、第3水準1-88-81', '眶'],
    ['アキュートアクセント付きE小文字、1-09-63', 'é'],
    ['「さんずい＋旡」、U+6C23、56-7', '氣'],
    ['「慨」の正字、20-1', '慨'],
    ['「穀」の「禾」に代えて「釆」、544-14', undefined],
    ['小書き平仮名ん、183-7', undefined],
  ])('%s -> %s', (desc, expected) => {
    expect(gaijiToUnicode(desc)).toBe(expected);
  });
});
