// OWNER: shell agent. Small display formatters shared by the app-shell screens.

/** Bytes as "17.3 MB" (decimal units, as iOS shows them). */
export function formatBytes(n: number | undefined | null): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return '—';
  if (n < 1000) return `${Math.round(n)} B`;
  if (n < 1e6) return `${Math.round(n / 1e3)} KB`;
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
  return `${(n / 1e9).toFixed(1)} GB`;
}

/** 12345 → "12,345字" */
export function formatChars(n: number): string {
  return `${n.toLocaleString('en-US')}字`;
}

/** 0.347 → "35%", 0 → "0%", tiny but non-zero → "1%", finished → "100%". */
export function formatPercent(fraction: number): string {
  if (!Number.isFinite(fraction) || fraction <= 0) return '0%';
  if (fraction >= 0.995) return '100%';
  return `${Math.max(1, Math.round(fraction * 100))}%`;
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}
