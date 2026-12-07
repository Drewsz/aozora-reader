// Renders a block's tokens as tappable spans with real <ruby>/<rt> furigana.
import { memo, type ReactNode } from 'react';
import { alignFurigana } from '../lib/furigana';
import type { Block, FuriganaMode, Token } from '../types';

/** Per-work reading corrections: key = correctionKey(token), value = corrected reading (hiragana). */
export type Corrections = Record<string, string>;

/** Key used for reading corrections: "surface|original reading". */
export function correctionKey(t: Pick<Token, 's' | 'r'>): string {
  return `${t.s}|${t.r ?? ''}`;
}

/** Punctuation / symbols / whitespace are never tappable. */
export function isTappable(t: Token): boolean {
  if (t.note) return true;
  if (t.pos?.startsWith('記号')) return false;
  return /\S/.test(t.s);
}

const KANA_RE = /[ぁ-ゟ゠-ヿ]/;
const toHira = (s: string) =>
  s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** Minimal prefix/suffix kana alignment, used when the shared aligner is unavailable. */
function simpleAlign(surface: string, reading: string): [string, string][] {
  let a = 0;
  while (
    a < surface.length &&
    a < reading.length &&
    KANA_RE.test(surface[a]) &&
    toHira(surface[a]) === reading[a]
  )
    a++;
  let z = 0;
  while (
    z < surface.length - a &&
    z < reading.length - a &&
    KANA_RE.test(surface[surface.length - 1 - z]) &&
    toHira(surface[surface.length - 1 - z]) === reading[reading.length - 1 - z]
  )
    z++;
  const mid = surface.slice(a, surface.length - z);
  const midR = reading.slice(a, reading.length - z);
  if (!mid || !midR) return [[surface, reading]];
  const out: [string, string][] = [];
  if (a) out.push([surface.slice(0, a), '']);
  out.push([mid, midR]);
  if (z) out.push([surface.slice(surface.length - z), '']);
  return out;
}

const alignCache = new Map<string, [string, string][]>();

/** Ruby pairs for a user-corrected reading. */
export function correctedRuby(surface: string, reading: string): [string, string][] {
  const key = `${surface}|${reading}`;
  let pairs = alignCache.get(key);
  if (!pairs) {
    try {
      pairs = alignFurigana(surface, reading);
    } catch {
      pairs = simpleAlign(surface, reading);
    }
    alignCache.set(key, pairs);
  }
  return pairs;
}

/** The token's furigana pairs as they should be displayed, or null for plain text. */
export function displayRuby(
  t: Token,
  mode: FuriganaMode,
  corrections?: Corrections,
): [string, string][] | null {
  if (mode === 'off') return null;
  const fixed = corrections?.[correctionKey(t)];
  if (fixed && mode === 'all') return correctedRuby(t.s, fixed);
  if (!t.ruby || t.ruby.length === 0) return null;
  if (mode === 'source' && !t.fromSource) return null;
  return t.ruby;
}

export function RubyRuns({ pairs }: { pairs: [string, string][] }): ReactNode {
  return pairs.map(([run, reading], k) =>
    reading ? (
      <ruby key={k}>
        {run}
        <rt>{reading}</rt>
      </ruby>
    ) : (
      run
    ),
  );
}

type BlockProps = {
  block: Block;
  furigana: FuriganaMode;
  corrections?: Corrections;
  /** Highlighted token range [start, end) within this block, or null. */
  hlStart?: number;
  hlEnd?: number;
};

/** One block's tokens. Tappable tokens carry data-t=<token index> (event delegation in the Reader). */
export const RubyText = memo(function RubyText({
  block,
  furigana,
  corrections,
  hlStart = -1,
  hlEnd = -1,
}: BlockProps) {
  const out: ReactNode[] = [];
  const toks = block.tokens;
  let plain = '';
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!isTappable(t)) {
      plain += t.s;
      continue;
    }
    if (plain) {
      out.push(plain);
      plain = '';
    }
    const pairs = displayRuby(t, furigana, corrections);
    let cls = t.note ? 't t-note' : 't';
    if (i >= hlStart && i < hlEnd) cls += ' t-hl';
    out.push(
      <span key={i} className={cls} data-t={i}>
        {pairs ? <RubyRuns pairs={pairs} /> : t.s}
      </span>,
    );
  }
  if (plain) out.push(plain);
  return <>{out}</>;
});
