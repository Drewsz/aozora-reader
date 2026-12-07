// OWNER: dict agent. Lookup chain for a tapped token.
import type { KanjiInfo, LookupResult, Token } from '../../types';

/**
 * Order: base form with matching reading, base form alone, surface form,
 * longest dictionary match starting at the tapped token (across following tokens),
 * then per-kanji fallback from KANJIDIC.
 */
export async function lookup(tokens: Token[], index: number): Promise<LookupResult> {
  throw new Error('not implemented');
}

export async function lookupKanji(chars: string): Promise<KanjiInfo[]> {
  throw new Error('not implemented');
}
