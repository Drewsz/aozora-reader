// OWNER: dict agent. Tiny dictionary in the shipped compact format, for tests only.
import { gzipSync, strToU8 } from 'fflate';
import type { DictVariant } from '../../types';
import { openDictDb, runImport } from './db';
import type { CompactEntry, CompactKanji, DictManifest } from './format';

export const COMMON: CompactEntry[] = [
  [1578850, ['行く', '往く'], ['いく', 'ゆく'], [[['v5k-s', 'vi'], ['to go', 'to move (towards)']]], 1],
  [1579110, ['行'], ['ぎょう', 'こう'], [[['n'], ['line', 'row']]], 1],
  [1358280, ['食べる', '喰べる'], ['たべる'], [[['v1', 'vt'], ['to eat']]], 1],
  [1450630, ['図書'], ['としょ'], [[['n'], ['books', 'documents']]], 1],
  [1450640, ['図書館'], ['としょかん'], [[['n'], ['library']]], 1],
  [1205560, ['館'], ['やかた', 'たて'], [[['n'], ['mansion', 'palace']]], 0],
  [1547720, ['来る'], ['くる'], [[['vk', 'vi'], ['to come']]], 1],
  [1547730, ['来る'], ['きたる'], [[['adj-pn'], ['next', 'forthcoming']]], 0],
  [1202230, ['有難う', '有り難う'], ['ありがとう'], [[['int'], ['thank you'], ['uk']]], 1],
  [1303050, ['刷る'], ['する'], [[['v5r', 'vt'], ['to print']]], 1],
  [1157170, ['為る'], ['する'], [[['vs-i'], ['to do'], ['uk']], [['vs-i'], ['to make (into)']]], 1],
  [1036810, [], ['コーヒー', 'コーヒ'], [[['n'], ['coffee']]], 1],
  [1579470, ['今日'], ['きょう', 'こんにち'], [[['n', 'adv'], ['today', 'this day']]], 1],
  [1289400, ['今日は', '今日わ'], ['こんにちは', 'こんにちわ'], [[['int'], ['hello', 'good day']]], 1],
  [1264540, ['言葉', '詞'], ['ことば', ['けとば', 0]], [[['n'], ['language', 'word']]], 1],
  [
    1000390,
    ['あっという間に', 'あっと言う間に'],
    ['あっというまに'],
    [[['exp', 'adv'], ['in an instant']]],
    1,
    ['アッという間に'],
    [],
  ],
  [1567890, ['鴨'], ['かも'], [[['n'], ['duck']]], 1],
];

/** The "full" variant has everything in common plus rarer words. */
export const FULL: CompactEntry[] = [...COMMON, [2830000, ['鴨長明'], ['かものちょうめい'], [[['n'], ['Kamo no Chōmei (fictional fixture)']]], 0]];

export const KANJI: CompactKanji[] = [
  ['行', ['コウ', 'ギョウ'], ['い.く', 'ゆ.く'], ['going', 'journey'], 6, 2, 4],
  ['食', ['ショク'], ['く.う', 'た.べる'], ['eat', 'food'], 9, 2, 4],
  ['図', ['ズ', 'ト'], ['え', 'はか.る'], ['map', 'drawing'], 7, 2, 3],
  ['書', ['ショ'], ['か.く'], ['write'], 10, 2, 4],
  ['館', ['カン'], ['やかた', 'たて'], ['building', 'mansion'], 16, 3, 3],
  ['来', ['ライ'], ['く.る'], ['come'], 7, 2, 4],
  ['鴨', ['オウ'], ['かも'], ['wild duck'], 16, 0, 1],
  ['長', ['チョウ'], ['なが.い'], ['long', 'leader'], 8, 2, 4],
  ['明', ['メイ', 'ミョウ'], ['あ.かり'], ['bright', 'light'], 8, 2, 4],
  ['今', ['コン', 'キン'], ['いま'], ['now'], 4, 2, 4],
  ['日', ['ニチ', 'ジツ'], ['ひ', '-び', '-か'], ['day', 'sun'], 4, 1, 4],
];

const gz = (data: unknown) => gzipSync(strToU8(JSON.stringify(data)));

/** Manifest + gzipped files, split into chunks of `chunk` entries, as build-dict.mjs writes them. */
export function fixtureFiles(chunk = 7): { manifest: DictManifest; files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  const variant = (name: DictVariant, entries: CompactEntry[]) => {
    const out = [];
    for (let i = 0; i * chunk < entries.length; i++) {
      const part = entries.slice(i * chunk, (i + 1) * chunk);
      const fname = `jmdict-${name}-${i}.json.gz`;
      const bytes = gz(part);
      files.set(fname, bytes);
      out.push({ name: fname, bytes: bytes.length, entries: part.length });
    }
    return { entries: entries.length, bytes: out.reduce((a, f) => a + f.bytes, 0), files: out };
  };
  const kanji = gz(KANJI);
  files.set('kanjidic.json.gz', kanji);
  const manifest: DictManifest = {
    format: 1,
    version: 'test+1',
    variants: { common: variant('common', COMMON), full: variant('full', FULL) },
    kanji: { file: 'kanjidic.json.gz', bytes: kanji.length, count: KANJI.length },
    tags: { 'v5k-s': 'Godan verb - Iku/Yuku special class', uk: 'word usually written using kana alone' },
  };
  return { manifest, files };
}

export const memoryFetch =
  (files: Map<string, Uint8Array>) =>
  async (name: string, onBytes: (n: number) => void): Promise<Uint8Array> => {
    const b = files.get(name);
    if (!b) throw new Error(`missing ${name}`);
    onBytes(b.length);
    return b;
  };

/** Installs the fixture through the real import path (everything but fetch and the worker). */
export async function installFixture(variant: DictVariant = 'common', batchSize = 4) {
  const { manifest, files } = fixtureFiles();
  return runImport({ db: await openDictDb(), manifest, variant, fetchFile: memoryFetch(files), batchSize });
}
