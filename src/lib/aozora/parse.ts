// OWNER: aozora agent. Decode Shift_JIS and parse an Aozora XHTML file into blocks.
import type { ParsedWork } from '../../types';

/** Decode bytes using the charset declared in the XML declaration / meta tag (default Shift_JIS). */
export function decodeAozora(bytes: ArrayBuffer): string {
  throw new Error('not implemented');
}

/** Parse decoded HTML (uses DOMParser; main thread or jsdom). */
export function parseAozoraHtml(html: string): ParsedWork {
  throw new Error('not implemented');
}
