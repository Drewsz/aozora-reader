// OWNER: nlp agent. Shared (main thread + worker) facts about the kuromoji dictionary files.

/** Cache Storage cache holding the gzipped dictionary files (and manifest), managed by the app itself. */
export const TOKENIZER_CACHE = 'aozora-tokenizer-v1';
/** Workbox runtime cache that may also hold copies of /kuromoji/ files (see vite.config.ts). */
export const SW_RUNTIME_CACHE = 'kuromoji-runtime';

/** The 12 IPADIC files kuromoji needs (fixed by its dictionary format). */
export const DICT_FILES = [
  'base.dat.gz',
  'check.dat.gz',
  'tid.dat.gz',
  'tid_pos.dat.gz',
  'tid_map.dat.gz',
  'cc.dat.gz',
  'unk.dat.gz',
  'unk_pos.dat.gz',
  'unk_map.dat.gz',
  'unk_char.dat.gz',
  'unk_compat.dat.gz',
  'unk_invoke.dat.gz',
] as const;
export type DictFileName = (typeof DICT_FILES)[number];

/** Sizes of the kuromoji 0.1.2 IPADIC files, used only if manifest.json can't be read. */
export const FALLBACK_SIZES: Record<DictFileName, number> = {
  'base.dat.gz': 3956825,
  'check.dat.gz': 3111633,
  'tid.dat.gz': 1605820,
  'tid_pos.dat.gz': 5916009,
  'tid_map.dat.gz': 1485576,
  'cc.dat.gz': 1692067,
  'unk.dat.gz': 10512,
  'unk_pos.dat.gz': 10540,
  'unk_map.dat.gz': 1190,
  'unk_char.dat.gz': 306,
  'unk_compat.dat.gz': 338,
  'unk_invoke.dat.gz': 1140,
};

/** public/kuromoji/manifest.json, written by scripts/copy-kuromoji-dict.mjs. */
export type DictManifest = {
  version?: string;
  files: { name: string; size: number }[];
  total: number;
};

export const MANIFEST_FILE = 'manifest.json';

/** Absolute URL of the dictionary folder, e.g. https://host/aozora-reader/kuromoji/ (ends with '/'). */
export function dictBaseUrl(): string {
  const base = import.meta.env?.BASE_URL ?? '/';
  return new URL(`${base.endsWith('/') ? base : `${base}/`}kuromoji/`, self.location.href).href;
}

export function fileSize(manifest: DictManifest | null, name: DictFileName): number {
  const size = manifest?.files.find((f) => f.name === name)?.size;
  return typeof size === 'number' && size > 0 ? size : FALLBACK_SIZES[name];
}

export function totalSize(manifest: DictManifest | null): number {
  return DICT_FILES.reduce((n, name) => n + fileSize(manifest, name), 0);
}

export async function openDictCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null; // insecure context (e.g. http LAN IP)
  try {
    return await caches.open(TOKENIZER_CACHE);
  } catch {
    return null;
  }
}

function isManifest(m: unknown): m is DictManifest {
  const o = m as DictManifest;
  return !!o && Array.isArray(o.files) && o.files.every((f) => typeof f?.name === 'string' && typeof f?.size === 'number');
}

/** manifest.json: from the cache if stored, else from the network (then stored). null if unavailable. */
export async function readManifest(baseUrl: string, cache: Cache | null): Promise<DictManifest | null> {
  const url = baseUrl + MANIFEST_FILE;
  try {
    const hit = await cache?.match(url);
    if (hit) {
      const m: unknown = await hit.json();
      if (isManifest(m)) return m;
    }
  } catch {
    /* fall through to the network */
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const body = await res.text();
    const m: unknown = JSON.parse(body);
    if (!isManifest(m)) return null;
    await cache?.put(url, new Response(body, { headers: { 'Content-Type': 'application/json' } })).catch(() => {});
    return m;
  } catch {
    return null;
  }
}
