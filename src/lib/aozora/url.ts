// OWNER: aozora agent. Validate a pasted link and build fetch URLs.
import type { AozoraLink } from '../../types';

export const MIRROR_BASE = 'https://raw.githubusercontent.com/takahashim/aozorabunko_html/master/cards/';

export type ParseLinkResult =
  | { ok: true; link: AozoraLink }
  | { ok: false; reason: 'card-page' | 'invalid'; message: string };

const EXAMPLE = 'https://www.aozora.gr.jp/cards/000196/files/975_15935.html';
const XHTML_LINK = '「いますぐXHTML版で読む」';

const WORK_PATH = /^\/cards\/(\d+)\/files\/([A-Za-z0-9_-]+)\.html$/;
const CARD_PATH = /^\/cards\/\d+\/card\d+\.html$/;

function invalid(message: string): ParseLinkResult {
  return { ok: false, reason: 'invalid', message };
}

/** Accept only https://www.aozora.gr.jp/cards/<digits>/files/<name>.html (http, missing www, whitespace tolerated). */
export function parseAozoraUrl(input: string): ParseLinkResult {
  let text = (input ?? '').trim();
  if (!text) return invalid(`Paste a link to an Aozora Bunko work, e.g. ${EXAMPLE}`);

  // Text shared from another app may carry a title around the link: pick the Aozora URL out of it.
  if (/\s/.test(text)) {
    const found = text.split(/\s+/).find((t) => /aozora\.gr\.jp\//i.test(t));
    if (found) text = found;
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`; // "www.aozora.gr.jp/cards/..."

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return invalid(`That doesn't look like a link. Paste a work link such as ${EXAMPLE}`);
  }

  const host = url.hostname.toLowerCase();
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || (host !== 'www.aozora.gr.jp' && host !== 'aozora.gr.jp')) {
    return invalid(`Only Aozora Bunko (www.aozora.gr.jp) links are supported, e.g. ${EXAMPLE}`);
  }

  const path = url.pathname;
  const m = WORK_PATH.exec(path);
  if (m) {
    const [, authorId, name] = m;
    const fileName = `${name}.html`;
    return {
      ok: true,
      link: {
        id: `${authorId}/${name}`,
        authorId,
        fileName,
        sourceUrl: `https://www.aozora.gr.jp/cards/${authorId}/files/${fileName}`,
      },
    };
  }

  if (CARD_PATH.test(path)) {
    return {
      ok: false,
      reason: 'card-page',
      message: `This is the work's library card (図書カード), not the text. On that page, open ${XHTML_LINK} and paste that link instead.`,
    };
  }

  if (/\.zip$/i.test(path)) {
    return invalid(`This is a zip download. Paste the ${XHTML_LINK} link from the work's 図書カード (it ends in .html) instead.`);
  }

  return invalid(
    `This Aozora page isn't a work's text. Open the work's 図書カード and paste the ${XHTML_LINK} link (…/cards/<number>/files/<name>.html).`,
  );
}

export function mirrorUrl(link: AozoraLink): string {
  return `${MIRROR_BASE}${link.authorId}/files/${link.fileName}`;
}

/** proxyBase like "https://aozora-proxy.example.workers.dev" -> "<proxyBase>/?url=<encoded sourceUrl>" */
export function proxyUrl(link: AozoraLink, proxyBase: string): string {
  const base = proxyBase.trim().replace(/\/+$/, '');
  return `${base}/?url=${encodeURIComponent(link.sourceUrl)}`;
}
