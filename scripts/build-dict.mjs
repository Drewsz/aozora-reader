// OWNER: dict agent. Downloads jmdict-simplified releases and writes compact files to public/dict/.
//
// Inputs (cached in .dict-cache/, downloaded once):
//   jmdict-eng-common-<tag>.json.zip, jmdict-eng-<tag>.json.zip, kanjidic2-en-<tag>.json.zip
// Outputs (public/dict/, gitignored, shipped with the app):
//   jmdict-common-<n>.json.gz, jmdict-full-<n>.json.gz, kanjidic.json.gz, manifest.json
//
// Compact JMdict entry (one JSON array per entry; see src/lib/dict/format.ts for the reader side):
//   [id, kanji[], kana[], senses[], flags, searchOnlyKanji[]?, searchOnlyKana[]?]
//   kanji:  written forms for display, common first, rare/irregular forms last (search-only forms excluded)
//   kana:   readings for display, common first; an item is [text, i, j, ...] when the reading applies
//           only to kanji[i], kanji[j] (otherwise a plain string)
//   senses: [pos[], gloss[], misc[]?, info[]?]  (misc also carries JMdict field and dialect tags)
//   flags:  bit 0 = common entry
// Compact KANJIDIC2 character: [literal, on[], kun[], meanings[], strokes, grade, jlpt]  (0 = unknown)
//
// Env: JMDICT_TAG (release tag, or "latest" to resolve via the GitHub API with GITHUB_TOKEN),
//      DICT_FORCE=1 or --force to rebuild even when public/dict/manifest.json is up to date.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { unzipSync } from 'fflate';

const PINNED_TAG = '3.6.2+20261201004531';
const FORMAT = 1; // bump when the output format changes, forces a rebuild
const CHUNK_TARGET = 15000; // entries per chunk file (chunks are balanced, so 10k–15k each)
const REPO = 'scriptin/jmdict-simplified';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.dict-cache');
const OUT = join(ROOT, 'public', 'dict');
const FORCE = process.argv.includes('--force') || process.env.DICT_FORCE === '1';

const RARE_TAGS = new Set(['rK', 'iK', 'oK', 'ik', 'ok', 'rk', 'io']);

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
const size = (n) => (n >= 1024 * 1024 ? mb(n) : kb(n));

async function resolveTag() {
  const want = process.env.JMDICT_TAG || PINNED_TAG;
  if (want !== 'latest') return want;
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'build-dict' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers });
  if (!res.ok) throw new Error(`GitHub API ${res.status} resolving latest release`);
  return (await res.json()).tag_name;
}

function assetNames(tag) {
  return {
    common: `jmdict-eng-common-${tag}.json.zip`,
    full: `jmdict-eng-${tag}.json.zip`,
    kanji: `kanjidic2-en-${tag}.json.zip`,
  };
}

function upToDate(tag) {
  const path = join(OUT, 'manifest.json');
  if (!existsSync(path)) return null;
  try {
    const m = JSON.parse(readFileSync(path, 'utf8'));
    if (m.version !== tag || m.format !== FORMAT) return null;
    const files = [...m.variants.common.files, ...m.variants.full.files, { name: m.kanji.file, bytes: m.kanji.bytes }];
    for (const f of files) {
      const p = join(OUT, f.name);
      if (!existsSync(p) || statSync(p).size !== f.bytes) return null;
    }
    return m;
  } catch {
    return null;
  }
}

async function download(name, tag) {
  const dest = join(CACHE, name);
  if (existsSync(dest) && statSync(dest).size > 0) return dest;
  // Release assets are public; no token needed (and it must not be forwarded to the CDN redirect).
  const url = `https://github.com/${REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const t = Date.now();
      const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'build-dict' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const tmp = `${dest}.part`;
      writeFileSync(tmp, buf);
      renameSync(tmp, dest);
      console.log(`build-dict: downloaded ${name} (${size(buf.length)}, ${Date.now() - t} ms)`);
      return dest;
    } catch (e) {
      lastErr = e;
      console.warn(`build-dict: download attempt ${attempt} failed: ${e.message}`);
    }
  }
  throw lastErr;
}

function readZippedJson(path) {
  let files;
  try {
    files = unzipSync(readFileSync(path), { filter: (f) => f.name.endsWith('.json') });
  } catch (e) {
    rmSync(path, { force: true }); // corrupt cache entry: drop it so the next run re-downloads
    throw new Error(`cannot unzip ${path}: ${e.message}`);
  }
  const names = Object.keys(files);
  if (names.length !== 1) throw new Error(`expected one .json in ${path}, found ${names.length}`);
  return JSON.parse(new TextDecoder().decode(files[names[0]]));
}

/** Stable sort: common forms first, rare/irregular/outdated last. */
function orderForms(forms) {
  const rank = (f) => (f.common ? 0 : f.tags.some((t) => RARE_TAGS.has(t)) ? 2 : 1);
  return forms
    .map((f, i) => [f, i])
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(([f]) => f);
}

function compactWord(w) {
  const searchOnlyK = w.kanji.filter((k) => k.tags.includes('sK'));
  const searchOnlyR = w.kana.filter((r) => r.tags.includes('sk'));
  const kanji = orderForms(w.kanji.filter((k) => !k.tags.includes('sK')));
  let kanaForms = orderForms(w.kana.filter((r) => !r.tags.includes('sk')));
  if (kanaForms.length === 0) kanaForms = orderForms(w.kana); // never leave an entry without a reading
  const kIndex = new Map(kanji.map((k, i) => [k.text, i]));
  const kana = kanaForms.map((r) => {
    if (kanji.length === 0 || r.appliesToKanji.includes('*')) return r.text;
    const idx = [...new Set(r.appliesToKanji.map((t) => kIndex.get(t)).filter((i) => i !== undefined))].sort(
      (a, b) => a - b,
    );
    return idx.length === kanji.length ? r.text : [r.text, ...idx];
  });
  const senses = [];
  for (const s of w.sense) {
    const gloss = s.gloss.filter((g) => g.lang === 'eng').map((g) => g.text);
    if (gloss.length === 0) continue;
    const sense = [s.partOfSpeech, gloss];
    const misc = [...s.misc, ...s.field, ...s.dialect];
    if (misc.length || s.info.length) sense.push(misc);
    if (s.info.length) sense.push(s.info);
    senses.push(sense);
  }
  if (senses.length === 0) return null;
  const common = w.kanji.some((k) => k.common) || w.kana.some((r) => r.common);
  const e = [Number(w.id), kanji.map((k) => k.text), kana, senses, common ? 1 : 0];
  if (searchOnlyK.length || searchOnlyR.length) {
    e.push(
      searchOnlyK.map((k) => k.text),
      searchOnlyR.map((r) => r.text),
    );
  }
  return e;
}

function compactKanji(c) {
  const on = [];
  const kun = [];
  const meanings = [];
  for (const g of c.readingMeaning?.groups ?? []) {
    for (const r of g.readings) {
      if (r.type === 'ja_on') on.push(r.value);
      else if (r.type === 'ja_kun') kun.push(r.value);
    }
    for (const m of g.meanings) if (m.lang === 'en') meanings.push(m.value);
  }
  return [c.literal, on, kun, meanings, c.misc.strokeCounts[0] ?? 0, c.misc.grade ?? 0, c.misc.jlptLevel ?? 0];
}

function writeGz(name, data) {
  const bytes = gzipSync(Buffer.from(JSON.stringify(data)), { level: 9 });
  writeFileSync(join(OUT, name), bytes);
  return bytes.length;
}

function writeVariant(variant, words) {
  const entries = words.map(compactWord).filter(Boolean);
  const nChunks = Math.max(1, Math.ceil(entries.length / CHUNK_TARGET));
  const per = Math.ceil(entries.length / nChunks);
  const files = [];
  for (let i = 0; i < nChunks; i++) {
    const part = entries.slice(i * per, (i + 1) * per);
    const name = `jmdict-${variant}-${i}.json.gz`;
    files.push({ name, bytes: writeGz(name, part), entries: part.length });
  }
  const bytes = files.reduce((a, f) => a + f.bytes, 0);
  console.log(`build-dict: ${variant}: ${entries.length} entries in ${files.length} files, ${size(bytes)} gzipped`);
  return { entries: entries.length, bytes, files };
}

function printSummary(m) {
  for (const v of ['common', 'full']) {
    const x = m.variants[v];
    console.log(`build-dict:   ${v.padEnd(6)} ${String(x.entries).padStart(6)} entries, ${x.files.length} files, ${size(x.bytes)}`);
  }
  console.log(`build-dict:   kanji  ${String(m.kanji.count).padStart(6)} chars, ${size(m.kanji.bytes)}`);
}

async function main() {
  const t0 = Date.now();
  const tag = await resolveTag();
  const existing = !FORCE && upToDate(tag);
  if (existing) {
    console.log(`build-dict: public/dict is up to date (${tag})`);
    printSummary(existing);
    return;
  }
  mkdirSync(CACHE, { recursive: true });
  mkdirSync(OUT, { recursive: true });

  const names = assetNames(tag);
  // Drop archives of other releases so the cache does not grow forever.
  const keep = new Set(Object.values(names));
  for (const f of readdirSync(CACHE)) if (f.endsWith('.zip') && !keep.has(f)) rmSync(join(CACHE, f), { force: true });

  const paths = {};
  for (const [k, n] of Object.entries(names)) paths[k] = await download(n, tag);

  // Remove previous outputs; manifest last-written means an interrupted run is never "up to date".
  rmSync(join(OUT, 'manifest.json'), { force: true });
  for (const f of readdirSync(OUT)) if (/^(jmdict-.*|kanjidic)\.json\.gz$/.test(f)) rmSync(join(OUT, f));

  const common = readZippedJson(paths.common);
  const tags = common.tags;
  const dictDate = common.dictDate;
  const commonOut = writeVariant('common', common.words);
  common.words = null;

  const full = readZippedJson(paths.full);
  Object.assign(tags, full.tags);
  const fullOut = writeVariant('full', full.words);
  full.words = null;

  const kd = readZippedJson(paths.kanji);
  const chars = kd.characters.map(compactKanji);
  const kanjiFile = 'kanjidic.json.gz';
  const kanjiBytes = writeGz(kanjiFile, chars);
  console.log(`build-dict: kanji: ${chars.length} characters, ${size(kanjiBytes)} gzipped`);

  const manifest = {
    format: FORMAT,
    version: tag,
    dictDate,
    kanjidicDate: kd.dictDate,
    variants: { common: commonOut, full: fullOut },
    kanji: { file: kanjiFile, bytes: kanjiBytes, count: chars.length },
    tags,
  };
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest));
  console.log(`build-dict: wrote public/dict (${tag}) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  printSummary(manifest);
}

main().catch((e) => {
  console.error(`build-dict: FAILED: ${e.stack || e}`);
  process.exit(1);
});
