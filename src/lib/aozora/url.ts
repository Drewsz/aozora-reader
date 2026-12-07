// OWNER: aozora agent. Validate a pasted link and build fetch URLs.
import type { AozoraLink } from '../../types';

export const MIRROR_BASE = 'https://raw.githubusercontent.com/takahashim/aozorabunko_html/master/cards/';

export type ParseLinkResult =
  | { ok: true; link: AozoraLink }
  | { ok: false; reason: 'card-page' | 'invalid'; message: string };

/** Accept only https://www.aozora.gr.jp/cards/<digits>/files/<name>.html (http, missing www, whitespace tolerated). */
export function parseAozoraUrl(input: string): ParseLinkResult {
  throw new Error('not implemented');
}

export function mirrorUrl(link: AozoraLink): string {
  throw new Error('not implemented');
}

/** proxyBase like "https://aozora-proxy.example.workers.dev" -> "<proxyBase>/?url=<encoded sourceUrl>" */
export function proxyUrl(link: AozoraLink, proxyBase: string): string {
  throw new Error('not implemented');
}
