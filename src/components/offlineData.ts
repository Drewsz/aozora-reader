// OWNER: shell agent. App-wide store for the offline data (tokeniser dictionary + JMdict):
// status, sizes and one running download job, shared by the Library first-run card and Settings.
// The job lives at module level so it keeps running (and reporting) across screen changes.
import { useSyncExternalStore } from 'react';
import type { DictStatus, DictVariant } from '../types';
import { errorMessage, formatBytes } from './format';

export type DataInfo = {
  loaded: boolean;
  tokenizer: { cached?: boolean; size?: number; error?: string };
  dict: { status?: DictStatus; sizes?: Record<DictVariant, number> | null; error?: string };
};

export type JobKind = 'all' | 'tokenizer' | 'dict-common' | 'dict-full';

export type Job =
  | { state: 'idle' }
  | { state: 'running'; kind: JobKind; phase: string; fraction?: number }
  | { state: 'error'; kind: JobKind; message: string }
  | { state: 'done'; kind: JobKind };

type State = { info: DataInfo; job: Job };

let state: State = {
  info: { loaded: false, tokenizer: {}, dict: {} },
  job: { state: 'idle' },
};
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useOfflineData(): State {
  return useSyncExternalStore(subscribe, () => state);
}

const loadTokenizer = () => import('../lib/tokenize');
const loadDict = () => import('../lib/dict/load');

// Fallback weights when the real sizes are unknown (bytes).
const DEFAULT_TOKENIZER_SIZE = 18e6;
const DEFAULT_DICT_SIZE: Record<DictVariant, number> = { common: 2e6, full: 10e6 };
const IMPORT_FACTOR = 5;

let refreshSeq = 0;

/** Re-read installed state and download sizes. Errors are stored per item, never thrown. */
export async function refreshOfflineData(): Promise<void> {
  const mine = ++refreshSeq;
  const tokenizer: DataInfo['tokenizer'] = {};
  const dict: DataInfo['dict'] = {};
  const tok = loadTokenizer().catch((e) => {
    tokenizer.error = errorMessage(e);
    return null;
  });
  const dic = loadDict().catch((e) => {
    dict.error = errorMessage(e);
    return null;
  });
  const [t, d] = await Promise.all([tok, dic]);
  await Promise.all([
    t?.tokenizerCached().then(
      (v) => void (tokenizer.cached = v),
      (e) => void (tokenizer.error = errorMessage(e)),
    ),
    t?.tokenizerDownloadSize().then(
      (v) => void (tokenizer.size = v),
      () => undefined,
    ),
    d?.dictStatus().then(
      (v) => void (dict.status = v),
      (e) => void (dict.error = errorMessage(e)),
    ),
    d?.dictDownloadSizes().then(
      (v) => void (dict.sizes = v),
      () => void (dict.sizes = null),
    ),
  ]);
  // A newer refresh (e.g. after a job finished) wins over an older one still in flight.
  if (mine === refreshSeq) set({ info: { loaded: true, tokenizer, dict } });
}

export function isDataReady(info: DataInfo): boolean {
  return info.tokenizer.cached === true && info.dict.status?.installed === true;
}

/**
 * Dictionary installed by the first-run step. "full" (~8 MB gzipped) rather than "common" (~1 MB):
 * literary texts are full of words the common subset lacks (e.g. 下人), and the tokeniser download
 * (~17 MB) dominates anyway. "common" stays available in Settings.
 */
export const FIRST_RUN_DICT: DictVariant = 'full';

/** Download size of whatever the first-run step still has to fetch (bytes), or undefined if unknown. */
export function missingDataSize(info: DataInfo): number | undefined {
  let total = 0;
  if (info.tokenizer.cached !== true) {
    if (info.tokenizer.size === undefined) return undefined;
    total += info.tokenizer.size;
  }
  if (info.dict.status?.installed !== true) {
    const s = info.dict.sizes?.[FIRST_RUN_DICT];
    if (s === undefined) return undefined;
    total += s;
  }
  return total;
}

let controller: AbortController | null = null;
let jobSeq = 0;

type Step = { kind: 'tokenizer' } | { kind: 'dict'; variant: DictVariant };

/** Start a download job (no-op if one is running). Resolves when it ends; never throws. */
export async function startDataJob(kind: JobKind): Promise<void> {
  if (state.job.state === 'running') return;
  const seq = ++jobSeq;
  controller = new AbortController();
  const { signal } = controller;
  const info = state.info;

  const steps: Step[] = [];
  if (kind === 'tokenizer') steps.push({ kind: 'tokenizer' });
  else if (kind === 'dict-common') steps.push({ kind: 'dict', variant: 'common' });
  else if (kind === 'dict-full') steps.push({ kind: 'dict', variant: 'full' });
  else {
    if (info.tokenizer.cached !== true) steps.push({ kind: 'tokenizer' });
    if (info.dict.status?.installed !== true) steps.push({ kind: 'dict', variant: FIRST_RUN_DICT });
  }

  // Weights approximate time: the tokeniser is a plain download; the dictionary is a small download
  // followed by a much slower import into IndexedDB (counted as IMPORT_FACTOR × its bytes).
  const weightOf = (s: Step) =>
    s.kind === 'tokenizer'
      ? info.tokenizer.size ?? DEFAULT_TOKENIZER_SIZE
      : (1 + IMPORT_FACTOR) * (info.dict.sizes?.[s.variant] ?? DEFAULT_DICT_SIZE[s.variant]);
  const totalWeight = steps.reduce((a, s) => a + weightOf(s), 0) || 1;
  let doneWeight = 0;

  const live = () => seq === jobSeq && !signal.aborted;
  const report = (phase: string, partialWeight: number | undefined, stepIndex: number) => {
    if (!live()) return;
    const prefix = steps.length > 1 ? `Step ${stepIndex + 1} of ${steps.length} · ` : '';
    const fraction = partialWeight === undefined ? undefined : (doneWeight + partialWeight) / totalWeight;
    set({ job: { state: 'running', kind, phase: prefix + phase, fraction } });
  };

  set({ job: { state: 'running', kind, phase: 'Starting…', fraction: 0 } });
  try {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const w = weightOf(step);
      if (step.kind === 'tokenizer') {
        report('Downloading reading data…', 0, i);
        const { initTokenizer } = await loadTokenizer();
        await initTokenizer((loaded, total) => {
          const frac = total > 0 ? Math.min(1, loaded / total) : undefined;
          report(
            total > 0
              ? `Downloading reading data… ${formatBytes(loaded)} of ${formatBytes(total)}`
              : 'Downloading reading data…',
            frac === undefined ? undefined : frac * w,
            i,
          );
        });
      } else {
        const label = step.variant === 'full' ? 'full dictionary' : 'dictionary';
        report(`Downloading ${label}…`, 0, i);
        const { importDictionary } = await loadDict();
        await importDictionary(
          step.variant,
          (p) => {
            const frac = p.total ? Math.min(1, p.loaded / p.total) : undefined;
            if (p.phase === 'download') {
              report(
                p.total
                  ? `Downloading ${label}… ${formatBytes(p.loaded)} of ${formatBytes(p.total)}`
                  : `Downloading ${label}… ${formatBytes(p.loaded)}`,
                frac === undefined ? undefined : (frac * w) / (1 + IMPORT_FACTOR),
                i,
              );
            } else {
              report(
                frac === undefined
                  ? `Installing ${label}… ${p.loaded.toLocaleString('en-US')} entries`
                  : `Installing ${label}… ${Math.round(frac * 100)}%`,
                frac === undefined ? undefined : (w + frac * w * IMPORT_FACTOR) / (1 + IMPORT_FACTOR),
                i,
              );
            }
          },
          signal,
        );
      }
      if (!live()) return;
      doneWeight += w;
    }
    if (seq !== jobSeq) return;
    await refreshOfflineData();
    set({ job: { state: 'done', kind } });
  } catch (err) {
    if (seq !== jobSeq) return;
    if (signal.aborted || (err as { name?: string })?.name === 'AbortError') {
      set({ job: { state: 'idle' } });
    } else {
      set({ job: { state: 'error', kind, message: errorMessage(err) } });
    }
    void refreshOfflineData();
  } finally {
    if (seq === jobSeq) controller = null;
  }
}

/**
 * Cancel the running job. The dictionary import stops at once; a tokeniser download that is
 * already under way finishes in the background (it is only cached, never half-installed).
 */
export function cancelDataJob() {
  jobSeq++;
  controller?.abort();
  controller = null;
  set({ job: { state: 'idle' } });
  void refreshOfflineData();
}

export function clearDataJob() {
  if (state.job.state !== 'running') set({ job: { state: 'idle' } });
}

export async function removeOfflineData(what: 'tokenizer' | 'dict'): Promise<void> {
  try {
    if (what === 'tokenizer') await (await loadTokenizer()).removeTokenizerCache();
    else await (await loadDict()).removeDictionary();
  } finally {
    await refreshOfflineData();
  }
}
