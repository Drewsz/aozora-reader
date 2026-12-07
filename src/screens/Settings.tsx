// OWNER: shell agent. Settings: offline data, storage, backup, reader defaults, fetching.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { FuriganaMode, Theme } from '../types';
import { requestPersistence, storageReport, type StorageReport } from '../lib/storage';
import { useAppPrefs, useReaderSettings } from '../lib/settings';
import { hrefFor } from '../lib/router';
import {
  BackupError,
  exportLibrary,
  importLibrary,
  type LibraryImportProgress,
  type LibraryImportSummary,
} from '../lib/backup';
import { isAbortError } from '../lib/importWork';
import AppHeader from '../components/AppHeader';
import ConfirmDialog from '../components/ConfirmDialog';
import { errorMessage, formatBytes, formatDate } from '../components/format';
import { IconChevronRight } from '../components/Icons';
import {
  cancelDataJob,
  clearDataJob,
  refreshOfflineData,
  removeOfflineData,
  startDataJob,
  useOfflineData,
  type JobKind,
} from '../components/offlineData';
import ProgressBar from '../components/ProgressBar';
import { version } from '../../package.json';

function Section({ title, footer, children }: { title: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="group">
      <h2 className="group__title">{title}</h2>
      <div className="group__body">{children}</div>
      {footer && <div className="group__footer">{footer}</div>}
    </section>
  );
}

function Row({ label, value, children }: { label: ReactNode; value?: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      <div className="row__main">
        <span className="row__label">{label}</span>
        {value !== undefined && <span className="row__value">{value}</span>}
      </div>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`segmented__opt${value === o.value ? ' segmented__opt--on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const JOB_LABEL: Record<JobKind, string> = {
  all: 'Reading and dictionary data',
  tokenizer: 'Reading data',
  'dict-common': 'Dictionary (common words)',
  'dict-full': 'Dictionary (full)',
};

function JobProgress({ kinds }: { kinds: JobKind[] }) {
  const { job } = useOfflineData();
  if (job.state === 'idle' || !kinds.includes(job.kind)) return null;
  if (job.state === 'running') {
    return (
      <div className="row row--stack">
        <ProgressBar value={job.fraction} label={`${JOB_LABEL[job.kind]} download`} />
        <div className="row__split">
          <span className="row__sub" aria-live="polite">
            {job.phase}
          </span>
          <button type="button" className="btn btn--plain btn--small" onClick={cancelDataJob}>
            Cancel
          </button>
        </div>
      </div>
    );
  }
  if (job.state === 'error') {
    return (
      <div className="row row--stack">
        <p className="notice notice--error" role="alert">
          Download failed: {job.message}
        </p>
        <div className="row__split">
          <span />
          <span className="btn-row">
            <button type="button" className="btn btn--plain btn--small" onClick={clearDataJob}>
              Dismiss
            </button>
            <button type="button" className="btn btn--secondary btn--small" onClick={() => void startDataJob(job.kind)}>
              Try again
            </button>
          </span>
        </div>
      </div>
    );
  }
  return null;
}

function DataSection() {
  const { info, job } = useOfflineData();
  const [confirm, setConfirm] = useState<'tokenizer' | 'dict' | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string>();
  const running = job.state === 'running';
  const st = info.dict.status;
  const sizes = info.dict.sizes;

  const doRemove = async () => {
    if (!confirm) return;
    setRemoving(true);
    setRemoveError(undefined);
    try {
      await removeOfflineData(confirm);
    } catch (err) {
      setRemoveError(`Couldn’t remove: ${errorMessage(err)}`);
    }
    setRemoving(false);
    setConfirm(null);
  };

  const download = (kind: JobKind) => {
    void requestPersistence();
    void startDataJob(kind);
  };

  const sizeLabel = (n?: number) => (n !== undefined ? ` (${formatBytes(n)})` : '');

  return (
    <>
      <Section
        title="Dictionary"
        footer="JMdict English glosses for tap-to-look-up, stored on this device. “Common” covers everyday words; “full” adds rare and archaic entries."
      >
        <Row
          label="Status"
          value={
            !info.loaded
              ? 'Checking…'
              : info.dict.error
                ? 'Unknown'
                : st?.installed
                  ? `Installed · ${st.variant === 'full' ? 'Full' : 'Common words'}`
                  : 'Not installed'
          }
        />
        {st?.installed && (
          <>
            <Row label="Entries" value={`${st.entryCount.toLocaleString('en-US')} words · ${st.kanjiCount.toLocaleString('en-US')} kanji`} />
            <Row label="Version" value={st.version} />
            <Row label="Installed" value={formatDate(st.installedAt)} />
          </>
        )}
        {info.dict.error && (
          <div className="row">
            <p className="row__error">Couldn’t read the dictionary status: {info.dict.error}</p>
          </div>
        )}
        <JobProgress kinds={['dict-common', 'dict-full', 'all']} />
        <div className="row row--buttons">
          <button
            type="button"
            className="btn btn--secondary btn--small"
            disabled={running || (st?.installed && st.variant === 'common')}
            onClick={() => download('dict-common')}
          >
            {st?.installed && st.variant === 'full' ? 'Switch to common' : 'Download common'}
            {sizeLabel(sizes?.common)}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--small"
            disabled={running || (st?.installed && st.variant === 'full')}
            onClick={() => download('dict-full')}
          >
            Download full{sizeLabel(sizes?.full)}
          </button>
          <button
            type="button"
            className="btn btn--danger-plain btn--small"
            disabled={running || !st?.installed}
            onClick={() => setConfirm('dict')}
          >
            Remove
          </button>
        </div>
      </Section>

      <Section
        title="Reading data"
        footer="The word splitter’s dictionary (kuromoji + IPADIC). It adds furigana when a work is imported."
      >
        <Row
          label="Downloaded"
          value={
            !info.loaded
              ? 'Checking…'
              : info.tokenizer.error
                ? 'Unknown'
                : info.tokenizer.cached
                  ? 'Yes'
                  : 'No'
          }
        />
        <Row label="Size" value={formatBytes(info.tokenizer.size)} />
        {info.tokenizer.error && (
          <div className="row">
            <p className="row__error">Couldn’t check the reading data: {info.tokenizer.error}</p>
          </div>
        )}
        <JobProgress kinds={['tokenizer']} />
        <div className="row row--buttons">
          <button
            type="button"
            className="btn btn--secondary btn--small"
            disabled={running || info.tokenizer.cached === true}
            onClick={() => download('tokenizer')}
          >
            Download{sizeLabel(info.tokenizer.size)}
          </button>
          <button
            type="button"
            className="btn btn--danger-plain btn--small"
            disabled={running || info.tokenizer.cached !== true}
            onClick={() => setConfirm('tokenizer')}
          >
            Remove
          </button>
        </div>
        {removeError && (
          <div className="row">
            <p className="row__error" role="alert">
              {removeError}
            </p>
          </div>
        )}
      </Section>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'dict' ? 'Remove the dictionary?' : 'Remove the reading data?'}
        message={
          confirm === 'dict'
            ? 'Tapping a word won’t show a dictionary entry until you download it again. Your saved works are kept.'
            : 'Saved works keep their furigana, but importing a new work will download the reading data again.'
        }
        confirmLabel="Remove"
        destructive
        busy={removing}
        onConfirm={doRemove}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

function StorageSection() {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [asked, setAsked] = useState<boolean | null>(null);

  const load = useCallback(async () => setReport(await storageReport()), []);
  useEffect(() => {
    void load();
  }, [load]);

  const ask = async () => {
    const ok = await requestPersistence();
    setAsked(ok);
    await load();
  };

  const used = report?.usage;
  const quota = report?.quota;
  return (
    <Section
      title="Storage"
      footer="iOS can still clear a web app’s data, and deleting the Home Screen icon deletes everything. Export your library now and then as a backup."
    >
      <Row
        label="Used"
        value={report === null ? 'Checking…' : used === undefined ? 'Not available' : `${formatBytes(used)}${quota ? ` of ${formatBytes(quota)}` : ''}`}
      />
      {used !== undefined && quota ? (
        <div className="row row--bar">
          <ProgressBar value={Math.max(used / quota, 0.004)} size="thin" label="Storage used" />
        </div>
      ) : null}
      <Row
        label="Kept by the browser"
        value={report === null ? 'Checking…' : report.persisted === undefined ? 'Unknown' : report.persisted ? 'Yes' : 'No'}
      />
      {report && report.persisted !== true && (
        <div className="row row--buttons">
          <button type="button" className="btn btn--secondary btn--small" onClick={ask}>
            Ask to keep data
          </button>
        </div>
      )}
      {asked === false && (
        <div className="row">
          <p className="row__sub">
            The browser didn’t grant persistent storage. On iPhone, using the app from the Home Screen helps.
          </p>
        </div>
      )}
    </Section>
  );
}

function BackupSection() {
  const [{ proxyBase }] = useAppPrefs();
  const [exportMsg, setExportMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<LibraryImportProgress | null>(null);
  const [summary, setSummary] = useState<LibraryImportSummary | null>(null);
  const [importError, setImportError] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => () => ctrl.current?.abort(), []);

  const doExport = async () => {
    setExporting(true);
    setExportMsg(null);
    try {
      const r = await exportLibrary();
      if (r.method !== 'cancelled') {
        const n = `${r.count} work${r.count === 1 ? '' : 's'}`;
        setExportMsg({ text: r.method === 'share' ? `Shared ${r.filename} (${n}).` : `Saved ${r.filename} (${n}).` });
      }
    } catch (err) {
      setExportMsg({ text: `Export failed: ${errorMessage(err)}`, error: true });
    }
    setExporting(false);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const c = new AbortController();
    ctrl.current = c;
    setSummary(null);
    setImportError(undefined);
    setProgress({ index: 0, total: 0, title: file.name });
    try {
      const s = await importLibrary(file, { proxyBase, signal: c.signal, onProgress: setProgress });
      setSummary(s);
    } catch (err) {
      if (!isAbortError(err)) setImportError(err instanceof BackupError ? err.message : `Import failed: ${errorMessage(err)}`);
    }
    setProgress(null);
    ctrl.current = null;
    if (fileRef.current) fileRef.current.value = '';
  };

  const stageFraction = (p: LibraryImportProgress) => {
    const s = p.stage;
    if (!s) return 0;
    switch (s.stage) {
      case 'check':
        return 0.02;
      case 'fetch':
        return 0.05 + 0.25 * (s.total ? s.loaded / s.total : 0.4);
      case 'parse':
        return 0.3;
      case 'prepare':
        return 0.3 + (0.1 * s.loaded) / (s.total || 1);
      case 'tokenize':
        return 0.4 + (0.55 * s.done) / (s.total || 1);
      case 'save':
        return 0.97;
    }
  };

  const busy = progress !== null;
  return (
    <Section
      title="Library backup"
      footer="The backup is a small file with each work’s link, reading position and corrections. Importing it downloads and processes the works again."
    >
      <div className="row row--buttons">
        <button type="button" className="btn btn--secondary btn--small" onClick={doExport} disabled={exporting || busy}>
          Export library
        </button>
        <label className={`btn btn--secondary btn--small${busy ? ' btn--disabled' : ''}`}>
          Import library
          <input
            ref={fileRef}
            className="visually-hidden"
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </label>
      </div>
      {exportMsg && (
        <div className="row">
          <p className={exportMsg.error ? 'row__error' : 'row__sub'} role={exportMsg.error ? 'alert' : 'status'}>
            {exportMsg.text}
          </p>
        </div>
      )}
      {progress && (
        <div className="row row--stack">
          <ProgressBar
            value={progress.total ? (progress.index + stageFraction(progress)) / progress.total : undefined}
            label="Library import progress"
          />
          <div className="row__split">
            <span className="row__sub" aria-live="polite">
              {progress.total ? (
                <>
                  {progress.index + 1} of {progress.total} · <span lang="ja">{progress.title}</span>
                </>
              ) : (
                'Reading the backup…'
              )}
            </span>
            <button type="button" className="btn btn--plain btn--small" onClick={() => ctrl.current?.abort()}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {importError && (
        <div className="row">
          <p className="row__error" role="alert">
            {importError}
          </p>
        </div>
      )}
      {summary && <ImportSummary s={summary} />}
    </Section>
  );
}

function ImportSummary({ s }: { s: LibraryImportSummary }) {
  const parts: string[] = [];
  parts.push(`Added ${s.imported.length} work${s.imported.length === 1 ? '' : 's'}`);
  if (s.skipped.length) parts.push(`${s.skipped.length} already in the library`);
  if (s.failed.length) parts.push(`${s.failed.length} failed`);
  return (
    <div className="row row--stack" role="status">
      <p className="row__sub">
        {s.total === 0 ? 'The backup contains no works.' : `${parts.join(' · ')}.`}
        {s.cancelled && ' Import cancelled.'}
      </p>
      {s.failed.length > 0 && (
        <ul className="failures">
          {s.failed.map((f) => (
            <li key={f.sourceUrl}>
              <strong lang="ja">{f.title}</strong>
              <span>{f.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SAMPLE_RUBY: [string, string, boolean][] = [
  ['吾輩', 'わがはい', true],
  ['は', '', false],
  ['猫', 'ねこ', false],
  ['である。', '', false],
  ['名前', 'なまえ', false],
  ['はまだ', '', false],
  ['無', 'な', false],
  ['い。', '', false],
];

function ReaderDefaults() {
  const [s, set] = useReaderSettings();
  const showRuby = (fromSource: boolean) => s.furigana === 'all' || (s.furigana === 'source' && fromSource);
  return (
    <Section title="Reader defaults" footer="These are also available from the controls inside the reader.">
      <div className={`preview preview--${s.theme}`} lang="ja" aria-label="Preview">
        <p style={{ fontSize: s.fontSize, lineHeight: s.lineHeight }}>
          {SAMPLE_RUBY.map(([text, reading, src], i) =>
            reading && showRuby(src) ? (
              <ruby key={i}>
                {text}
                <rt>{reading}</rt>
              </ruby>
            ) : (
              <span key={i}>{text}</span>
            ),
          )}
        </p>
      </div>
      <Row label="Font size" value={`${s.fontSize} px`}>
        <div className="stepper">
          <button
            type="button"
            className="stepper__btn"
            aria-label="Smaller text"
            disabled={s.fontSize <= 14}
            onClick={() => set({ fontSize: Math.max(14, s.fontSize - 1) })}
          >
            <span className="stepper__a stepper__a--small">A</span>
          </button>
          <button
            type="button"
            className="stepper__btn"
            aria-label="Larger text"
            disabled={s.fontSize >= 32}
            onClick={() => set({ fontSize: Math.min(32, s.fontSize + 1) })}
          >
            <span className="stepper__a">A</span>
          </button>
        </div>
      </Row>
      <div className="row row--stack">
        <div className="row__main">
          <label className="row__label" htmlFor="line-height">
            Line spacing
          </label>
          <span className="row__value">{s.lineHeight.toFixed(1)}</span>
        </div>
        <input
          id="line-height"
          className="range"
          type="range"
          min={1.6}
          max={3}
          step={0.1}
          value={s.lineHeight}
          onChange={(e) => set({ lineHeight: Math.round(Number(e.target.value) * 10) / 10 })}
        />
      </div>
      <div className="row row--stack">
        <span className="row__label">Theme</span>
        <Segmented<Theme>
          label="Theme"
          value={s.theme}
          onChange={(theme) => set({ theme })}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'sepia', label: 'Sepia' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      </div>
      <div className="row row--stack">
        <span className="row__label">Furigana</span>
        <Segmented<FuriganaMode>
          label="Furigana"
          value={s.furigana}
          onChange={(furigana) => set({ furigana })}
          options={[
            { value: 'all', label: 'All words' },
            { value: 'source', label: 'From the file' },
            { value: 'off', label: 'Off' },
          ]}
        />
      </div>
    </Section>
  );
}

const PROXY_RE = /^(https:\/\/[^\s/]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)(\/\S*)?$/i;

function FetchSection() {
  const [prefs, setPrefs] = useAppPrefs();
  const [draft, setDraft] = useState(prefs.proxyBase);
  const [touched, setTouched] = useState(false);

  const trimmed = draft.trim();
  const invalid = trimmed !== '' && !PROXY_RE.test(trimmed);
  const showInvalid = invalid && touched;

  // Saved on every valid edit (so leaving the screen never loses it); invalid drafts aren't saved.
  const onChange = (v: string) => {
    setDraft(v);
    const t = v.trim();
    if ((t === '' || PROXY_RE.test(t)) && t !== prefs.proxyBase) setPrefs({ proxyBase: t });
  };

  return (
    <Section
      title="Fetching"
      footer={
        <>
          Works are downloaded from a GitHub mirror of Aozora Bunko that stops in 2023. To add newer works, run the small
          proxy described in <code>worker/README.md</code> in the app’s repository and enter its address here. Leave empty
          to use the mirror only.
        </>
      }
    >
      <div className="row row--stack">
        <label className="row__label" htmlFor="proxy-url">
          Fetch proxy URL
        </label>
        <input
          id="proxy-url"
          className={`text-input${showInvalid ? ' text-input--invalid' : ''}`}
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="https://aozora-proxy.example.workers.dev"
          value={draft}
          aria-invalid={showInvalid || undefined}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setTouched(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        {showInvalid && (
          <p className="row__error" role="alert">
            Enter an https:// address. It isn’t saved until it is valid.
          </p>
        )}
      </div>
    </Section>
  );
}

export default function Settings() {
  useEffect(() => {
    void refreshOfflineData();
  }, []);

  return (
    <div className="screen">
      <AppHeader title="Settings" back={{ href: hrefFor({ name: 'library' }), label: 'Library' }} />
      <main className="screen__body screen__body--groups">
        <DataSection />
        <StorageSection />
        <BackupSection />
        <ReaderDefaults />
        <FetchSection />
        <section className="group">
          <div className="group__body">
            <a className="row row--link" href={hrefFor({ name: 'about' })}>
              <span className="row__label">About &amp; credits</span>
              <IconChevronRight className="row__chevron" />
            </a>
          </div>
        </section>
        <p className="app-version">
          <span lang="ja">青空</span> Reader {version}
        </p>
      </main>
    </div>
  );
}
