// OWNER: aozora agent. Decode Shift_JIS and parse an Aozora XHTML file into blocks.
import type { ParsedBlock, ParsedWork, Segment } from '../../types';
import { jisx0213ToUnicode } from './jisx0213';

/** Shown for a gaiji whose real character we can't determine. */
export const GAIJI_PLACEHOLDER = '〓';

/* ------------------------------------------------------------------ decode */

const DECODABLE = new Set(['shift_jis', 'utf-8', 'euc-jp', 'iso-2022-jp']);

/** Charset declared in the XML declaration / meta tag of the first 1 KB (ASCII-safe), default shift_jis. */
export function sniffCharset(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  let head = '';
  const n = Math.min(bytes.length, 1024);
  for (let i = 0; i < n; i++) head += String.fromCharCode(bytes[i]);
  const m =
    /<\?xml[^>]*\bencoding\s*=\s*["']\s*([\w.:-]+)/i.exec(head) ?? /<meta[^>]*\bcharset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head);
  if (m) {
    try {
      const enc = new TextDecoder(m[1].toLowerCase()).encoding; // normalises labels (sjis, windows-31j, utf8, …)
      if (DECODABLE.has(enc)) return enc;
    } catch {
      /* unknown label (e.g. cp932): fall through */
    }
  }
  return 'shift_jis';
}

/** Decode bytes using the charset declared in the XML declaration / meta tag (default Shift_JIS). */
export function decodeAozora(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return new TextDecoder(sniffCharset(u8)).decode(u8);
}

/* ------------------------------------------------------------------ gaiji */

const VARIANT_SUFFIX = '(?:の(?:正字|旧字|旧字体|新字|異体字|俗字|本字|古字|略字|別体))?';
const SINGLE_CHAR = new RegExp(`^「(.)」${VARIANT_SUFFIX}(?:、|$)`, 'u');

/**
 * Best-effort Unicode for a gaiji description such as 「てへん＋丑」、第4水準2-12-93.
 * Uses (in order) an explicit U+XXXX, a JIS X 0213 men-ku-ten code, or a description that is a single
 * real character (「X」, 「X」の旧字 …). Returns undefined when unknown.
 */
export function gaijiToUnicode(desc: string, code?: [number, number, number]): string | undefined {
  const u = /U\+([0-9A-Fa-f]{4,6})/.exec(desc);
  if (u) {
    const cp = parseInt(u[1], 16);
    if (cp > 0x1f && cp <= 0x10ffff) return String.fromCodePoint(cp);
  }
  const jis = code ?? jisCode(desc);
  if (jis) {
    const ch = jisx0213ToUnicode(...jis);
    if (ch) return ch;
  }
  const single = SINGLE_CHAR.exec(desc);
  if (single && !/[＋／\s]/.test(single[1])) return single[1];
  return undefined;
}

/** "第3水準1-84-77" or a bare "、1-13-21" -> [plane, row, cell]. Two-part numbers are page-line refs, not codes. */
function jisCode(desc: string): [number, number, number] | undefined {
  const m = /(?:第[34]水準|^|、)([12])-(\d{1,2})-(\d{1,2})(?=、|$|\s)/.exec(desc);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

function gaijiSegment(desc: string, code?: [number, number, number]): Segment {
  return { text: gaijiToUnicode(desc, code) ?? GAIJI_PLACEHOLDER, note: desc };
}

/** alt "※(「てへん＋丑」、第4水準2-12-93)" -> "「てへん＋丑」、第4水準2-12-93" */
function imgDescription(img: Element): string {
  const alt = (img.getAttribute('alt') ?? '').trim();
  const inner = /^※\s*[（(](.*)[）)]$/s.exec(alt);
  return (inner ? inner[1] : alt.replace(/^※/, '')).trim();
}

function imgCode(img: Element): [number, number, number] | undefined {
  const m = /gaiji\/([12])-(\d{1,2})\/\1-\2-(\d{1,2})\.png/.exec(img.getAttribute('src') ?? '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

function isGaijiImg(el: Element): boolean {
  return el.classList.contains('gaiji') || /(^|\/)gaiji\//.test(el.getAttribute('src') ?? '');
}

function gaijiImgSegment(img: Element): Segment {
  const desc = imgDescription(img) || (img.getAttribute('src') ?? '').replace(/^.*\//, '');
  return gaijiSegment(desc, imgCode(img));
}

/* ------------------------------------------------------------------ helpers */

const ELEMENT = 1;
const TEXT = 3;

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'head', 'link', 'meta', 'iframe', 'object', 'svg', 'math']);
const BLOCK_TAGS = new Set([
  'div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody',
  'tfoot', 'tr', 'td', 'th', 'caption', 'blockquote', 'center', 'pre', 'hr', 'section', 'article', 'figure', 'figcaption',
]);

const tagOf = (el: Element) => el.localName.toLowerCase();
const isHidden = (el: Element) => /display\s*:\s*none/i.test(el.getAttribute('style') ?? '');

/** Source newlines/tabs are formatting only; Aozora lines end at <br />. */
const cleanText = (s: string) => s.replace(/[\r\n\t]+/g, '');

function headingLevel(el: Element): 1 | 2 | 3 | undefined {
  for (const c of Array.from(el.classList)) {
    if (/ko-midashi$/.test(c)) return 3;
    if (/naka-midashi$/.test(c)) return 2;
    if (/o-midashi$/.test(c)) return 1;
  }
  switch (tagOf(el)) {
    case 'h1':
    case 'h2':
    case 'h3':
      return 1;
    case 'h4':
      return 2;
    case 'h5':
    case 'h6':
      return 3;
  }
  return undefined;
}

/** jisage_N class, else style margin-left: Nem. */
function indentOf(el: Element): number | undefined {
  for (const c of Array.from(el.classList)) {
    const m = /^jisage_(\d+)$/.exec(c);
    if (m) return Number(m[1]);
  }
  const m = /margin-left\s*:\s*(\d+(?:\.\d+)?)\s*em/i.exec(el.getAttribute('style') ?? '');
  return m ? Number(m[1]) : undefined;
}

/* ------------------------------------------------------------------ body */

type Ctx = { kind: 'p' | 'indent' | 'heading'; level?: 1 | 2 | 3; indent?: number };

class BlockBuilder {
  blocks: ParsedBlock[] = [];
  line: Segment[] = [];
  ctx: Ctx = { kind: 'p' };

  pushText(text: string) {
    if (!text) return;
    const last = this.line[this.line.length - 1];
    if (last && last.ruby === undefined && last.note === undefined) last.text += text;
    else this.line.push({ text });
  }

  pushSegment(seg: Segment) {
    if (seg.ruby === undefined && seg.note === undefined) this.pushText(seg.text);
    else if (seg.text) this.line.push(seg);
  }

  /** A ［＃…］ note. Preceded by ※ it describes a gaiji; otherwise it is an editorial/typesetting note and dropped. */
  pushNote(raw: string) {
    let s = raw.trim();
    if (s.startsWith('※')) {
      this.pushText('※');
      s = s.slice(1);
    }
    const desc = s.replace(/^［＃/, '').replace(/］$/, '').trim();
    const last = this.line[this.line.length - 1];
    if (last && last.ruby === undefined && last.note === undefined && last.text.endsWith('※')) {
      last.text = last.text.slice(0, -1);
      if (!last.text) this.line.pop();
      this.line.push(gaijiSegment(desc));
    }
  }

  /** Plain text that may still contain ※［＃…］ / ［＃…］ notation (files without span.notes). */
  pushRawText(text: string) {
    const re = /［＃[^］]*］/g;
    let at = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      this.pushText(text.slice(at, m.index));
      this.pushNote(m[0]);
      at = m.index + m[0].length;
    }
    this.pushText(text.slice(at));
  }

  endLine(fromBr: boolean) {
    const segs = this.line;
    this.line = [];
    const empty = segs.every((s) => s.note === undefined && s.ruby === undefined && /^[\s　]*$/.test(s.text));
    if (empty) {
      if (fromBr) this.blocks.push({ kind: 'blank', segments: [] });
      return;
    }
    const block: ParsedBlock = { kind: this.ctx.kind, segments: segs };
    if (this.ctx.kind === 'heading' && this.ctx.level) block.level = this.ctx.level;
    if (this.ctx.indent) block.indent = this.ctx.indent;
    this.blocks.push(block);
  }
}

function walkChildren(node: Node, b: BlockBuilder) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === TEXT) b.pushRawText(cleanText((child as Text).data));
    else if (child.nodeType === ELEMENT) walkElement(child as Element, b);
  }
}

function walkElement(el: Element, b: BlockBuilder) {
  const tag = tagOf(el);
  if (SKIP_TAGS.has(tag) || isHidden(el)) return;
  if (tag === 'br') return b.endLine(true);
  if (tag === 'img') {
    if (isGaijiImg(el)) b.pushSegment(gaijiImgSegment(el));
    return; // illustrations etc. are skipped
  }
  if (tag === 'rt' || tag === 'rp' || tag === 'rtc') return;
  if (tag === 'ruby') {
    for (const seg of rubySegments(el)) b.pushSegment(seg);
    return;
  }
  if (el.classList.contains('notes')) return b.pushNote(el.textContent ?? '');

  const level = headingLevel(el);
  if (!level && !BLOCK_TAGS.has(tag)) return walkChildren(el, b); // inline: em.sesame_dot, a, span, sub, …

  // Block element: its content forms its own line(s).
  b.endLine(false);
  const outer = b.ctx;
  const ctx: Ctx = { ...outer };
  const indent = indentOf(el);
  if (indent !== undefined) {
    ctx.indent = indent;
    if (ctx.kind !== 'heading') ctx.kind = indent > 0 ? 'indent' : 'p';
  }
  if (level) {
    ctx.kind = 'heading';
    ctx.level = level;
  }
  b.ctx = ctx;
  if (tag === 'hr') b.endLine(true); // a rule inside the text: scene break
  walkChildren(el, b);
  b.endLine(false);
  b.ctx = outer;
}

/** <ruby><rb>base</rb><rp>（</rp><rt>reading</rt><rp>）</rp></ruby> -> one Segment (base may hold a gaiji). */
function rubySegments(ruby: Element): Segment[] {
  const base = new BlockBuilder();
  let reading = '';
  for (const child of Array.from(ruby.childNodes)) {
    if (child.nodeType === TEXT) base.pushRawText(cleanText((child as Text).data));
    else if (child.nodeType === ELEMENT) {
      const el = child as Element;
      const tag = tagOf(el);
      if (tag === 'rt') reading += el.textContent ?? '';
      else if (tag === 'rtc' || tag === 'rp') continue;
      else if (tag === 'rb') walkChildren(el, base);
      else walkElement(el, base);
    }
  }
  const segs = base.line;
  const text = segs.map((s) => s.text).join('');
  reading = cleanText(reading).trim();
  if (!text) return [];
  if (!reading) return segs;
  const notes = segs.filter((s) => s.note !== undefined).map((s) => s.note as string);
  const seg: Segment = { text, ruby: reading };
  if (notes.length) seg.note = notes.join(' / ');
  return [seg];
}

const isBlank = (b: ParsedBlock) => b.kind === 'blank';

/** Collapse blank runs, drop leading/trailing blanks and blanks next to headings (headings have their own spacing). */
function tidyBlanks(blocks: ParsedBlock[]): ParsedBlock[] {
  const out: ParsedBlock[] = [];
  for (const b of blocks) {
    if (isBlank(b) && (out.length === 0 || isBlank(out[out.length - 1]) || out[out.length - 1].kind === 'heading')) continue;
    if (b.kind === 'heading' && out.length && isBlank(out[out.length - 1])) out.pop();
    out.push(b);
  }
  while (out.length && isBlank(out[out.length - 1])) out.pop();
  return out;
}

/**
 * Classical texts such as 方丈記 come as one huge line where an unpaired 』 marks each paragraph end.
 * When the body has 』 but no 『 at all, split blocks at every 』 and drop it (it's a marker, not a quote).
 * Bodies that contain any 『 are left alone.
 */
function splitClassicalParagraphs(blocks: ParsedBlock[]): ParsedBlock[] {
  let open = 0;
  let close = 0;
  for (const b of blocks) {
    for (const s of b.segments) {
      if (s.note !== undefined || s.ruby !== undefined) continue;
      for (const ch of s.text) {
        if (ch === '『') open++;
        else if (ch === '』') close++;
      }
    }
  }
  if (open > 0 || close < 2) return blocks;

  const out: ParsedBlock[] = [];
  for (const b of blocks) {
    if (b.kind !== 'p' && b.kind !== 'indent') {
      out.push(b);
      continue;
    }
    let cur: Segment[] = [];
    const flush = () => {
      if (cur.some((s) => s.note !== undefined || s.ruby !== undefined || s.text.trim())) out.push({ ...b, segments: cur });
      cur = [];
    };
    for (const s of b.segments) {
      if (s.note !== undefined || s.ruby !== undefined || !s.text.includes('』')) {
        cur.push(s);
        continue;
      }
      const parts = s.text.split('』');
      parts.forEach((part, i) => {
        if (i > 0) flush();
        if (part) cur.push({ text: part });
      });
    }
    flush();
  }
  return out;
}

/* ------------------------------------------------------------------ plain text (title, biblio) */

function plainText(root: Element): string {
  let out = '';
  // Block boundaries start a new line but never add an empty one; only <br /> does that.
  const softBreak = () => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  const visit = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === TEXT) {
        out += cleanText((child as Text).data);
        continue;
      }
      if (child.nodeType !== ELEMENT) continue;
      const el = child as Element;
      const tag = tagOf(el);
      if (SKIP_TAGS.has(tag) || tag === 'rp' || tag === 'rt' || isHidden(el)) continue;
      if (tag === 'br') out += '\n';
      else if (tag === 'img') {
        if (isGaijiImg(el)) {
          const desc = imgDescription(el);
          out += gaijiToUnicode(desc, imgCode(el)) ?? (el.getAttribute('alt') ?? GAIJI_PLACEHOLDER);
        }
      } else if (tag === 'td' || tag === 'th') {
        visit(el);
        out += ' ';
      } else if (BLOCK_TAGS.has(tag)) {
        softBreak();
        visit(el);
        softBreak();
      } else visit(el);
    }
  };
  visit(root);
  return out
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').replace(/^ +/, '').replace(/[ 　]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim();

function metaContent(doc: Document, name: string): string {
  return (doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? '').trim();
}

/* ------------------------------------------------------------------ parse */

/** Parse decoded HTML (uses DOMParser; main thread or jsdom). */
export function parseAozoraHtml(html: string): ParsedWork {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const text = (sel: string) =>
    Array.from(doc.querySelectorAll(sel))
      .map((el) => oneLine(plainText(el)))
      .filter(Boolean);

  // <title> is "<author> <title>"
  const docTitle = (doc.querySelector('title')?.textContent ?? '').trim();
  const sp = docTitle.search(/[ 　]/);
  const titleFromHead = sp > 0 ? docTitle.slice(sp + 1).trim() : docTitle;
  const authorFromHead = sp > 0 ? docTitle.slice(0, sp) : '';

  let title = text('h1.title')[0] || metaContent(doc, 'DC.Title') || titleFromHead;
  const subtitle = text('h2.subtitle')[0];
  if (subtitle) title = `${title}　${subtitle}`;
  const author = text('h2.author').join('、') || metaContent(doc, 'DC.Creator') || authorFromHead;
  const translator = text('h2.translator')
    .map((t) => t.replace(/[ 　]*(?:共訳|訳|譯)$/, ''))
    .filter(Boolean)
    .join('、');

  const biblio = ['div.bibliographical_information', 'div.notation_notes']
    .map((sel) => doc.querySelector(sel))
    .filter((el): el is Element => !!el)
    .map(plainText)
    .filter(Boolean)
    .join('\n\n');

  const builder = new BlockBuilder();
  const main = doc.querySelector('div.main_text');
  if (main) walkChildren(main, builder);
  else if (doc.body) {
    // Very old files: everything in <body> except the header and the trailing notes.
    for (const el of Array.from(
      doc.body.querySelectorAll('h1.title, h2, div.metadata, div.bibliographical_information, div.notation_notes, div#card'),
    ))
      el.remove();
    walkChildren(doc.body, builder);
  }
  builder.endLine(false);

  const blocks = tidyBlanks(splitClassicalParagraphs(builder.blocks));
  const work: ParsedWork = { title, author, biblio, blocks };
  if (translator) work.translator = translator;
  return work;
}
