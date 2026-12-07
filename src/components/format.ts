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

/** Time since `ms`: "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then a date. */
export function formatAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  if (ms >= startOfToday) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.ceil((startOfToday - ms) / 86400000);
  if (days <= 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return formatDate(ms);
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}
