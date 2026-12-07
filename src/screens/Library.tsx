// OWNER: shell agent. Library: saved works, most recently opened first.
import { useCallback, useEffect, useRef, useState, type MouseEvent, type TouchEvent } from 'react';
import type { Work } from '../types';
import { deleteWork, listWorks } from '../lib/storage';
import { hrefFor, navigate } from '../lib/router';
import AppHeader, { IconButton } from '../components/AppHeader';
import ConfirmDialog from '../components/ConfirmDialog';
import ContinueReading, { pickContinueWork } from '../components/ContinueReading';
import DataDownloadCard from '../components/DataDownloadCard';
import { errorMessage, formatChars, formatPercent } from '../components/format';
import { IconGear, IconMore, IconPlus, IconTrash } from '../components/Icons';
import { clearDataJob, isDataReady, refreshOfflineData, useOfflineData } from '../components/offlineData';
import ProgressBar from '../components/ProgressBar';

const EXAMPLE_URL = 'https://www.aozora.gr.jp/cards/000879/files/127_15260.html';
const FIRST_RUN_KEY = 'aozora.firstRunDataDone';
const ACTION_WIDTH = 88; // px revealed by a swipe

function firstRunDone(): boolean {
  try {
    return localStorage.getItem(FIRST_RUN_KEY) === '1';
  } catch {
    return false;
  }
}

function markFirstRunDone() {
  try {
    localStorage.setItem(FIRST_RUN_KEY, '1');
  } catch {
    /* ignore */
  }
}

export default function Library() {
  const [works, setWorks] = useState<Work[] | null>(null);
  const [loadError, setLoadError] = useState<string>();
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Work | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [cardDismissed, setCardDismissed] = useState(firstRunDone);
  const [statusTimedOut, setStatusTimedOut] = useState(false);
  const { info, job } = useOfflineData();

  const reload = useCallback(async () => {
    try {
      setWorks(await listWorks());
    } catch (err) {
      setLoadError(errorMessage(err));
      setWorks([]);
    }
  }, []);

  useEffect(() => {
    void reload();
    void refreshOfflineData();
    // Don't hold the screen back if a status check hangs.
    const t = setTimeout(() => setStatusTimedOut(true), 1500);
    return () => clearTimeout(t);
  }, [reload]);

  // Once everything is installed the first-run card never comes back.
  useEffect(() => {
    if (info.loaded && isDataReady(info)) markFirstRunDone();
  }, [info]);

  const ready = works !== null && (info.loaded || statusTimedOut);
  const showCard =
    ready &&
    !cardDismissed &&
    (job.state === 'running' ||
      job.state === 'error' ||
      (job.state === 'done' && job.kind === 'all') ||
      (info.loaded && !isDataReady(info)));

  const continueWork = works ? pickContinueWork(works) : undefined;

  const dismissCard = () => {
    markFirstRunDone();
    setCardDismissed(true);
    clearDataJob();
  };

  const doDelete = async () => {
    if (!confirm) return;
    setDeleting(true);
    try {
      await deleteWork(confirm.id);
    } catch (err) {
      setLoadError(`Couldn’t delete: ${errorMessage(err)}`);
    }
    setDeleting(false);
    setConfirm(null);
    setOpenId(null);
    await reload();
  };

  return (
    <div className="screen">
      <AppHeader
        brand
        title={
          <>
            青空 <span className="brand-latin">Reader</span>
          </>
        }
        actions={
          <>
            <IconButton label="Settings" href={hrefFor({ name: 'settings' })}>
              <IconGear />
            </IconButton>
            <IconButton label="Add a work" href={hrefFor({ name: 'add' })} className="icon-btn--accent">
              <IconPlus />
            </IconButton>
          </>
        }
      />
      <main className="screen__body" onClick={() => openId && setOpenId(null)}>
        {ready && (
          <>
            {continueWork && <ContinueReading work={continueWork} />}
            {showCard && <DataDownloadCard onDismiss={dismissCard} />}
            {loadError && (
              <p className="notice notice--error" role="alert">
                {loadError}
              </p>
            )}
            {works && works.length > 0 ? (
              <>
                {continueWork && <h2 className="group__title library__label">Library</h2>}
                <ul className="work-list" aria-label="Saved works">
                  {works.map((w) => (
                    <WorkRow
                      key={w.id}
                      work={w}
                      open={openId === w.id}
                      anyOpen={openId !== null}
                      onOpenChange={(o) => setOpenId(o ? w.id : null)}
                      onDelete={() => setConfirm(w)}
                    />
                  ))}
                </ul>
              </>
            ) : (
              <EmptyState />
            )}
          </>
        )}
      </main>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? `Delete 「${confirm.title}」?` : ''}
        message="The saved text, your reading position and corrections will be removed from this device. You can add the work again from its link."
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={doDelete}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

function EmptyState() {
  return (
    <section className="empty">
      <div className="empty__mark" aria-hidden="true">
        青空
      </div>
      <h2 className="empty__title">Your library is empty</h2>
      <p className="empty__text">
        Add a work by pasting the link to its XHTML text on Aozora Bunko (青空文庫). On the work’s card page, open
        「いますぐXHTML版で読む」 and copy that address. For example:
      </p>
      <a className="empty__example" href={hrefFor({ name: 'add', url: EXAMPLE_URL })}>
        <span className="empty__example-title">羅生門 · 芥川龍之介</span>
        <span className="empty__example-url">{EXAMPLE_URL}</span>
      </a>
      <a className="btn btn--primary btn--block" href={hrefFor({ name: 'add' })}>
        <IconPlus />
        Add a work
      </a>
    </section>
  );
}

function WorkRow({
  work,
  open,
  anyOpen,
  onOpenChange,
  onDelete,
}: {
  work: Work;
  open: boolean;
  anyOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
}) {
  const frontRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    x: number;
    y: number;
    dir?: 'h' | 'v';
    offset: number;
    longPress?: ReturnType<typeof setTimeout>;
  } | null>(null);
  const suppressClick = useRef(false);

  const setOffset = (px: number, animate: boolean) => {
    const el = frontRef.current;
    if (!el) return;
    el.style.transition = animate ? '' : 'none';
    el.style.transform = px ? `translateX(${px}px)` : '';
  };

  useEffect(() => {
    setOffset(open ? -ACTION_WIDTH : 0, true);
  }, [open]);

  const endGesture = () => {
    const g = gesture.current;
    if (g?.longPress) clearTimeout(g.longPress);
    gesture.current = null;
    return g;
  };

  const onTouchStart = (e: TouchEvent) => {
    suppressClick.current = false;
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const longPress = setTimeout(() => {
      // Long-press: reveal the delete action (fallback for people who don't swipe).
      suppressClick.current = true;
      endGesture();
      navigator.vibrate?.(10);
      onOpenChange(true);
    }, 550);
    gesture.current = { x: t.clientX, y: t.clientY, offset: open ? -ACTION_WIDTH : 0, longPress };
  };

  const onTouchMove = (e: TouchEvent) => {
    const g = gesture.current;
    if (!g) return;
    const t = e.touches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (!g.dir) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (g.longPress) clearTimeout(g.longPress);
      g.longPress = undefined;
      g.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
    }
    if (g.dir !== 'h') return;
    const base = open ? -ACTION_WIDTH : 0;
    let next = base + dx;
    if (next > 0) next = next / 4; // rubber band to the right
    if (next < -ACTION_WIDTH) next = -ACTION_WIDTH + (next + ACTION_WIDTH) / 3;
    g.offset = next;
    setOffset(next, false);
  };

  const onTouchEnd = () => {
    const g = endGesture();
    if (!g || g.dir !== 'h') return;
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 350);
    const shouldOpen = g.offset < -ACTION_WIDTH / 2;
    setOffset(shouldOpen ? -ACTION_WIDTH : 0, true);
    if (shouldOpen !== open) onOpenChange(shouldOpen);
  };

  const onRowClick = (e: MouseEvent) => {
    e.stopPropagation();
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (open || anyOpen) {
      onOpenChange(false);
      return;
    }
    navigate({ name: 'read', id: work.id });
  };

  const pct = formatPercent(work.progress);

  return (
    <li className={`work-row${open ? ' work-row--open' : ''}`}>
      <div className="work-row__actions" aria-hidden={!open}>
        <button
          type="button"
          className="work-row__delete"
          tabIndex={open ? 0 : -1}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <IconTrash />
          <span>Delete</span>
        </button>
      </div>
      <div
        ref={frontRef}
        className="work-row__front"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        onContextMenu={(e) => e.preventDefault()}
      >
        <button
          type="button"
          className="work-row__open"
          onClick={onRowClick}
          aria-label={`${work.title}, ${work.author}, ${pct} read`}
        >
          <span className="work-row__line">
            <span className="work-row__title" lang="ja">
              {work.title}
            </span>
            <span className={`work-row__pct${work.progress > 0 ? ' work-row__pct--started' : ''}`}>{pct}</span>
          </span>
          <span className="work-row__meta">
            <span lang="ja">{work.author || '—'}</span>
            <span className="work-row__dot" aria-hidden="true">
              ·
            </span>
            <span>{formatChars(work.charCount)}</span>
          </span>
          <ProgressBar value={work.progress} size="thin" className="work-row__bar" />
        </button>
        <button
          type="button"
          className="work-row__more icon-btn"
          aria-label={`More actions for ${work.title}`}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            onOpenChange(!open);
          }}
        >
          <IconMore />
        </button>
      </div>
    </li>
  );
}
