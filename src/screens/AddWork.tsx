// OWNER: shell agent. Add a work by pasting its Aozora Bunko XHTML link.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ImportError, importWork, isAbortError, type ImportStage } from '../lib/importWork';
import { hrefFor, navigate } from '../lib/router';
import { useAppPrefs } from '../lib/settings';
import AppHeader from '../components/AppHeader';
import { errorMessage, formatBytes } from '../components/format';
import { IconClipboard } from '../components/Icons';

const EXAMPLE_URL = 'https://www.aozora.gr.jp/cards/000879/files/127_15260.html';

type UiError = { message: string; suggestProxy: boolean };

function stageInfo(s: ImportStage): { label: string; value?: number } {
  switch (s.stage) {
    case 'check':
      return { label: 'Checking the link…', value: 0.02 };
    case 'fetch': {
      const f = s.total ? Math.min(1, s.loaded / s.total) : undefined;
      return {
        label:
          f !== undefined
            ? `Downloading… ${Math.round(f * 100)}%`
            : s.loaded > 0
              ? `Downloading… ${formatBytes(s.loaded)}`
              : 'Downloading…',
        value: 0.03 + 0.25 * (f ?? 0.4),
      };
    }
    case 'parse':
      return { label: 'Reading the text…', value: 0.3 };
    case 'prepare': {
      const f = s.total ? Math.min(1, s.loaded / s.total) : 0;
      return { label: `Downloading reading data… ${Math.round(f * 100)}%`, value: 0.3 + 0.1 * f };
    }
    case 'tokenize': {
      const f = s.total ? s.done / s.total : 0;
      return {
        label: `Adding readings… ${s.done.toLocaleString('en-US')} / ${s.total.toLocaleString('en-US')}`,
        value: 0.4 + 0.56 * f,
      };
    }
    case 'save':
      return { label: 'Saving…', value: 0.98 };
  }
}

const canPaste = () => typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';

function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export default function AddWork({ initialUrl }: { initialUrl?: string }) {
  const [url, setUrl] = useState(initialUrl ?? '');
  const [stage, setStage] = useState<ImportStage | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [{ proxyBase }] = useAppPrefs();
  const ctrl = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const online = useOnline();
  const busy = stage !== null;

  // A new #/add?url=… while this screen is open (e.g. shared from another app) replaces the field.
  useEffect(() => {
    if (initialUrl) {
      setUrl(initialUrl);
      setError(null);
    }
  }, [initialUrl]);

  useEffect(() => () => ctrl.current?.abort(), []);

  const run = async (input: string) => {
    if (busy) return;
    if (!input.trim()) {
      setError({ message: 'Paste the link to a work first.', suggestProxy: false });
      inputRef.current?.focus();
      return;
    }
    inputRef.current?.blur();
    const c = new AbortController();
    ctrl.current = c;
    setError(null);
    setStage({ stage: 'check' });
    try {
      const { id } = await importWork(input, { proxyBase, signal: c.signal, onProgress: setStage });
      if (c.signal.aborted) return;
      navigate({ name: 'read', id }, { replace: true });
    } catch (err) {
      if (c.signal.aborted || isAbortError(err)) {
        setStage(null);
        return;
      }
      setStage(null);
      setError(
        err instanceof ImportError
          ? { message: err.message, suggestProxy: err.suggestProxy }
          : { message: `Import failed: ${errorMessage(err)}`, suggestProxy: false },
      );
    } finally {
      if (ctrl.current === c) ctrl.current = null;
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void run(url);
  };

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        setUrl(text);
        setError(null);
      } else {
        setError({ message: 'The clipboard is empty.', suggestProxy: false });
      }
    } catch {
      setError({ message: 'Couldn’t read the clipboard. Long-press the field and choose Paste.', suggestProxy: false });
      inputRef.current?.focus();
    }
  };

  const cancel = () => {
    ctrl.current?.abort();
    setStage(null);
  };

  const info = stage ? stageInfo(stage) : null;

  return (
    <div className="screen">
      <AppHeader title="Add a work" back={{ href: hrefFor({ name: 'library' }), label: 'Library' }} />
      <main className="screen__body">
        <form className="add-form card" onSubmit={onSubmit} noValidate>
          <label className="field-label" htmlFor="add-url">
            Link to the work’s XHTML text
          </label>
          <div className="add-form__row">
            <input
              ref={inputRef}
              id="add-url"
              className={`text-input${error ? ' text-input--invalid' : ''}`}
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              placeholder="https://www.aozora.gr.jp/cards/…/files/….html"
              value={url}
              disabled={busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'add-error' : undefined}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
            />
            {canPaste() && (
              <button type="button" className="btn btn--secondary add-form__paste" onClick={paste} disabled={busy}>
                <IconClipboard />
                Paste
              </button>
            )}
          </div>

          {error && (
            <div id="add-error" className="notice notice--error" role="alert">
              <p>{error.message}</p>
              {error.suggestProxy && (
                <p>
                  <a href={hrefFor({ name: 'settings' })}>Open Settings → Fetching</a>
                </p>
              )}
            </div>
          )}

          {!online && !busy && !error && (
            <p className="notice notice--info">You’re offline. Adding a work needs a connection.</p>
          )}

          {busy && info ? (
            // Same height as the Import button it replaces, so nothing below moves.
            <div className="import-progress">
              <div
                className="import-progress__meter"
                role="progressbar"
                aria-label="Import progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={info.value === undefined ? undefined : Math.round(info.value * 100)}
                aria-valuetext={info.label}
              >
                <div
                  className="import-progress__fill"
                  style={{ transform: `scaleX(${Math.min(1, Math.max(0, info.value ?? 0))})` }}
                />
                <span className="import-progress__label" aria-live="polite">
                  {info.label}
                </span>
              </div>
              <button type="button" className="btn btn--plain" onClick={cancel}>
                Cancel
              </button>
            </div>
          ) : (
            <button type="submit" className="btn btn--primary btn--block">
              Import
            </button>
          )}
        </form>

        <section className="help">
          <h2 className="help__title">Where to find the link</h2>
          <ol className="help__steps">
            <li>
              Open the work’s card page (<span lang="ja">図書カード</span>) on{' '}
              <a href="https://www.aozora.gr.jp/" target="_blank" rel="noopener noreferrer">
                aozora.gr.jp
              </a>
              .
            </li>
            <li>
              Under <span lang="ja">ファイルのダウンロード</span>, tap{' '}
              <strong lang="ja">「いますぐXHTML版で読む」</strong>.
            </li>
            <li>Copy the address of the page that opens and paste it above.</li>
          </ol>
          <p className="help__tip">
            When a work has both a <span lang="ja">新字新仮名</span> and an older-spelling (<span lang="ja">旧字旧仮名</span>)
            edition, choose <strong lang="ja">新字新仮名</strong>: readings and dictionary lookups are much more accurate.
          </p>
          <p className="help__tip">
            Example:{' '}
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => {
                setUrl(EXAMPLE_URL);
                setError(null);
              }}
            >
              <span lang="ja">羅生門</span> (<span lang="ja">芥川龍之介</span>)
            </button>
          </p>
        </section>
      </main>
    </div>
  );
}
