// Reader settings and app preferences, persisted in localStorage, shared via a tiny store + hook.
import { useSyncExternalStore } from 'react';
import type { ReaderSettings } from '../types';

export const DEFAULT_READER: ReaderSettings = {
  fontSize: 19,
  lineHeight: 2.1,
  theme: 'light',
  furigana: 'all',
  writingMode: 'horizontal',
};

export type AppPrefs = {
  /** Optional CORS proxy base URL (see worker/). Empty = mirror only. */
  proxyBase: string;
};

export const DEFAULT_PREFS: AppPrefs = { proxyBase: '' };

function makeStore<T extends object>(key: string, defaults: T) {
  let value: T = { ...defaults };
  try {
    const raw = localStorage.getItem(key);
    if (raw) value = { ...defaults, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(patch: Partial<T>) {
      value = { ...value, ...patch };
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* ignore */
      }
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export const readerSettings = makeStore<ReaderSettings>('aozora.reader', DEFAULT_READER);
export const appPrefs = makeStore<AppPrefs>('aozora.prefs', DEFAULT_PREFS);

export function useReaderSettings(): [ReaderSettings, (p: Partial<ReaderSettings>) => void] {
  const v = useSyncExternalStore(readerSettings.subscribe, readerSettings.get);
  return [v, readerSettings.set];
}

export function useAppPrefs(): [AppPrefs, (p: Partial<AppPrefs>) => void] {
  const v = useSyncExternalStore(appPrefs.subscribe, appPrefs.get);
  return [v, appPrefs.set];
}
