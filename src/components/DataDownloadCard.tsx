// OWNER: shell agent. One-time first-run card in the Library: download the tokeniser data and the
// JMdict dictionary (FIRST_RUN_DICT) in one go, with combined progress, cancel and retry.
import { requestPersistence } from '../lib/storage';
import { formatBytes } from './format';
import { IconDownload } from './Icons';
import { cancelDataJob, missingDataSize, startDataJob, useOfflineData } from './offlineData';
import ProgressBar from './ProgressBar';

export default function DataDownloadCard({ onDismiss }: { onDismiss: () => void }) {
  const { info, job } = useOfflineData();
  const size = missingDataSize(info);
  const running = job.state === 'running';
  const failed = job.state === 'error';
  const statusError = !running && !failed ? (info.tokenizer.error ?? info.dict.error) : undefined;

  const start = () => {
    void requestPersistence();
    void startDataJob('all');
  };

  if (job.state === 'done' && job.kind === 'all') {
    return (
      <section className="card data-card" aria-labelledby="data-card-title" role="status">
        <div className="data-card__head">
          <span className="data-card__glyph data-card__glyph--done" aria-hidden="true">
            済
          </span>
          <div>
            <h2 id="data-card-title" className="data-card__title">
              Ready to read offline
            </h2>
            <p className="data-card__text">Furigana and word look-up now work without a connection.</p>
          </div>
        </div>
        <div className="data-card__actions">
          <button type="button" className="btn btn--secondary" onClick={onDismiss}>
            Done
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="card data-card" aria-labelledby="data-card-title">
      <div className="data-card__head">
        <span className="data-card__glyph" aria-hidden="true">
          読
        </span>
        <div>
          <h2 id="data-card-title" className="data-card__title">
            Download reading and dictionary data
          </h2>
          <p className="data-card__text">
            Furigana and tap-to-look-up need a word splitter and the JMdict dictionary on this phone. It’s a
            one-time download{size !== undefined ? <> of about <strong>{formatBytes(size)}</strong></> : null};
            after that everything works offline.
          </p>
        </div>
      </div>

      {running ? (
        <div className="data-card__progress">
          <ProgressBar value={job.fraction} label="Download progress" />
          <div className="data-card__row">
            <span className="data-card__phase" aria-live="polite">
              {job.phase}
            </span>
            <button type="button" className="btn btn--plain btn--small" onClick={cancelDataJob}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          {failed && (
            <p className="notice notice--error" role="alert">
              Download failed: {job.message}
            </p>
          )}
          {statusError && <p className="data-card__hint">Couldn’t check what’s installed: {statusError}</p>}
          <div className="data-card__actions">
            <button type="button" className="btn btn--primary" onClick={start}>
              <IconDownload />
              {failed ? 'Try again' : size !== undefined ? `Download ${formatBytes(size)}` : 'Download'}
            </button>
            <button type="button" className="btn btn--plain" onClick={onDismiss}>
              Not now
            </button>
          </div>
          <p className="data-card__hint">Best on Wi-Fi. You can also do this later in Settings.</p>
        </>
      )}
    </section>
  );
}
