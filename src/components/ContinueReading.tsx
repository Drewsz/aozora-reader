// "Continue reading" card for the Library: the work read most recently, how far in, when,
// and a few lines of the passage where the reader stopped. One tap resumes at that spot.
import { useEffect, useState } from 'react';
import type { Block, Work } from '../types';
import { getBlockRange } from '../lib/storage';
import { hrefFor } from '../lib/router';
import { formatAgo, formatPercent } from './format';
import ProgressBar from './ProgressBar';

const FINISHED = 0.995;
const SNIPPET_CHARS = 110;
const LOOK_BACK = 80; // how far back to look for the start of the sentence

/** The most recently read work that has been started and isn't finished, if any. */
export function pickContinueWork(works: Work[]): Work | undefined {
  const lastRead = (w: Work) => w.readAt ?? w.openedAt;
  return works
    .filter((w) => w.progress < FINISHED && (w.readAt !== undefined || w.progress > 0))
    .sort((a, b) => lastRead(b) - lastRead(a))[0];
}

const blockText = (b: Block) => b.tokens.map((t) => t.s).join('');

/**
 * Text from the saved position onwards: starts at the beginning of the sentence containing
 * `offset` (fraction of the first block), continues into following blocks if short.
 */
export function snippetFrom(blocks: Block[], offset: number): string {
  let out = '';
  let lead = '';
  for (const [i, b] of blocks.entries()) {
    if (b.kind === 'blank') continue;
    let text = blockText(b);
    if (i === 0 && offset > 0) {
      let start = Math.min(text.length, Math.floor(offset * text.length));
      const floor = Math.max(0, start - LOOK_BACK);
      let j = start;
      while (j > floor && !'。！？」』'.includes(text[j - 1])) j--;
      if (j > floor || floor === 0) start = j;
      else lead = '…';
      text = text.slice(start);
    }
    text = text.replace(/^[\s　]+/, '');
    if (!text) continue;
    out += (out ? '　' : '') + text;
    if (out.length >= SNIPPET_CHARS) break;
  }
  if (!out) return '';
  return lead + (out.length > SNIPPET_CHARS ? out.slice(0, SNIPPET_CHARS) + '…' : out);
}

export default function ContinueReading({ work }: { work: Work }) {
  const [snippet, setSnippet] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getBlockRange(work.id, work.position.block, 8)
      .then((blocks) => alive && setSnippet(snippetFrom(blocks, work.position.offset)))
      .catch(() => alive && setSnippet(''));
    return () => {
      alive = false;
    };
  }, [work.id, work.position.block, work.position.offset]);

  const pct = formatPercent(work.progress);
  const when = formatAgo(work.readAt ?? work.openedAt);

  return (
    <section className="continue" aria-label="Continue reading">
      <h2 className="group__title">Continue reading</h2>
      <a
        className="continue-card card"
        href={hrefFor({ name: 'read', id: work.id })}
        aria-label={`Continue reading ${work.title} by ${work.author}, ${pct} read, last read ${when}`}
      >
        <span className="continue-card__head">
          <span className="continue-card__title" lang="ja">
            {work.title}
          </span>
          <span className="continue-card__pct">{pct}</span>
        </span>
        <span className="continue-card__meta">
          <span lang="ja">{work.author || '—'}</span>
          <span aria-hidden="true">·</span>
          <span>{when}</span>
        </span>
        {snippet === null ? (
          <span className="continue-card__snippet continue-card__snippet--loading" aria-hidden="true" />
        ) : (
          snippet && (
            <span className="continue-card__snippet" lang="ja">
              {snippet}
            </span>
          )
        )}
        <ProgressBar value={work.progress} size="thin" className="continue-card__bar" />
        <span className="continue-card__cta">
          Resume
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </a>
    </section>
  );
}
