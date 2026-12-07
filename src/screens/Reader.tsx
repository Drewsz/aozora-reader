// OWNER: reader agent.
// Reader screen: virtualised block list (window scrolling; vertical-rl uses an element scroller),
// furigana via <ruby>, tap-to-lookup bottom sheet, reader controls, continuous position saving.
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react';
import { useVirtualizer, useWindowVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import BottomSheet from '../components/BottomSheet';
import ReaderControls from '../components/ReaderControls';
import { RubyText, type Corrections } from '../components/RubyText';
import WordPopup, { type LookupFn } from '../components/WordPopup';
import { hrefFor } from '../lib/router';
import { useReaderSettings } from '../lib/settings';
import {
  getBlocks,
  getCorrections,
  getWork,
  markOpened,
  setCorrections as saveCorrections,
  updatePosition,
} from '../lib/storage';
import type { Block, ReaderSettings, Theme, Work } from '../types';

type Pos = Work['position'];
type Hl = { block: number; start: number; end: number };
type Popup = { block: number; index: number };

type Load =
  | { status: 'loading'; work?: Work }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; work: Work; blocks: Block[] };

/** Page background per theme (also used for <meta name="theme-color"> and body while reading). */
export const THEME_BG: Record<Theme, string> = {
  light: '#faf8f3',
  sepia: '#f3e8cf',
  dark: '#161514',
};

/* ------------------------------------------------------------------ */

export default function Reader({ workId }: { workId: string }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [settings, setSettings] = useReaderSettings();
  const [corrections, setCorrections] = useState<Corrections>({});
  const [devLookup, setDevLookup] = useState<LookupFn | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    setLoad({ status: 'loading' });
    (async () => {
      try {
        if (import.meta.env.DEV && workId === 'dev/sample') {
          const dev = await import('../dev/sampleWork');
          await dev.ensureSampleWork();
          if (/mockdict/.test(location.hash)) setDevLookup(() => dev.sampleLookup);
        }
        const work = await getWork(workId);
        if (!alive) return;
        if (!work) {
          setLoad({ status: 'missing' });
          return;
        }
        setLoad({ status: 'loading', work });
        markOpened(workId).catch(() => {});
        const [blocks, corr] = await Promise.all([
          getBlocks(workId),
          getCorrections(workId).catch(() => ({}) as Corrections),
        ]);
        if (!alive) return;
        setCorrections(corr);
        setLoad({ status: 'ready', work, blocks });
      } catch (e) {
        if (alive) setLoad({ status: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      alive = false;
    };
  }, [workId]);

  useThemeChrome(settings.theme);

  const style = {
    '--rd-fs': `${settings.fontSize}px`,
    '--rd-lh': String(settings.lineHeight),
  } as CSSProperties;
  const rootClass = `reader rd-theme-${settings.theme} rd-${settings.writingMode}`;

  if (load.status === 'ready') {
    return (
      <div className={rootClass} style={style}>
        <ReaderView
          work={load.work}
          blocks={load.blocks}
          settings={settings}
          setSettings={setSettings}
          corrections={corrections}
          setCorrections={setCorrections}
          lookupFn={devLookup}
        />
      </div>
    );
  }

  return (
    <div className={rootClass} style={style}>
      <div className="rd-bar rd-bar-static">
        <a className="rd-iconbtn" href={hrefFor({ name: 'library' })} aria-label="Back to library">
          <BackIcon />
        </a>
        <div className="rd-bar-title">
          {load.status === 'loading' && load.work && (
            <>
              <span className="rd-bar-work">{load.work.title}</span>
              <span className="rd-bar-author">{load.work.author}</span>
            </>
          )}
        </div>
        <span className="rd-iconbtn" aria-hidden="true" />
      </div>
      {load.status === 'loading' && (
        <div className="rd-placeholder" aria-busy="true" aria-label="Loading">
          {load.work && (
            <header className="rd-front">
              <h1 className="rd-title">{load.work.title}</h1>
              <p className="rd-author">{load.work.author}</p>
            </header>
          )}
          <div className="rd-skel">
            {Array.from({ length: 8 }, (_, i) => (
              <span key={i} className="rd-skel-line" style={{ width: `${70 + ((i * 37) % 30)}%` }} />
            ))}
          </div>
        </div>
      )}
      {load.status === 'missing' && (
        <div className="rd-message">
          <p>This work is not in your library.</p>
          <p className="rd-message-sub">It may have been deleted, or the link is wrong.</p>
          <a className="rd-button" href={hrefFor({ name: 'library' })}>
            Back to library
          </a>
        </div>
      )}
      {load.status === 'error' && (
        <div className="rd-message">
          <p>Could not open this work.</p>
          <p className="rd-message-sub">{load.message}</p>
          <a className="rd-button" href={hrefFor({ name: 'library' })}>
            Back to library
          </a>
        </div>
      )}
    </div>
  );
}

/** Theme the page background + theme-color meta while reading (iOS overscroll), restore on unmount. */
function useThemeChrome(theme: Theme) {
  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
    const prev = {
      metas: metas.map((m) => m.content),
      body: body.style.backgroundColor,
      html: html.style.backgroundColor,
      scheme: html.style.colorScheme,
    };
    const bg = THEME_BG[theme];
    metas.forEach((m) => (m.content = bg));
    body.style.backgroundColor = bg;
    html.style.backgroundColor = bg;
    html.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
    return () => {
      metas.forEach((m, i) => (m.content = prev.metas[i]));
      body.style.backgroundColor = prev.body;
      html.style.backgroundColor = prev.html;
      html.style.colorScheme = prev.scheme;
    };
  }, [theme]);
}

/* ------------------------------------------------------------------ */

type Metrics = { chars: Int32Array; prefix: Float64Array; total: number };

function computeMetrics(blocks: Block[]): Metrics {
  const chars = new Int32Array(blocks.length);
  const prefix = new Float64Array(blocks.length + 1);
  for (let i = 0; i < blocks.length; i++) {
    let c = 0;
    for (const t of blocks[i].tokens) c += t.s.length;
    chars[i] = c;
    prefix[i + 1] = prefix[i] + c;
  }
  return { chars, prefix, total: prefix[blocks.length] };
}

function progressOf(pos: Pos, m: Metrics): number {
  if (m.total <= 0 || m.chars.length === 0) return 0;
  const b = Math.min(Math.max(pos.block, 0), m.chars.length - 1);
  return Math.min(1, Math.max(0, (m.prefix[b] + pos.offset * m.chars[b]) / m.total));
}

function ReaderView({
  work,
  blocks,
  settings,
  setSettings,
  corrections,
  setCorrections,
  lookupFn,
}: {
  work: Work;
  blocks: Block[];
  settings: ReaderSettings;
  setSettings: (p: Partial<ReaderSettings>) => void;
  corrections: Corrections;
  setCorrections: (c: Corrections) => void;
  lookupFn?: LookupFn;
}) {
  const metrics = useMemo(() => computeMetrics(blocks), [blocks]);
  const startPos = useMemo<Pos>(() => {
    const p = work.position ?? { block: 0, offset: 0 };
    const block = Math.min(Math.max(0, Math.floor(p.block || 0)), Math.max(0, blocks.length - 1));
    const offset = Math.min(1, Math.max(0, Number(p.offset) || 0));
    return { block, offset };
  }, [work.id]);
  const posRef = useRef<Pos>(startPos);
  const progressRef = useRef<number>(progressOf(startPos, metrics));
  const atStart = startPos.block === 0 && startPos.offset === 0;

  const [chrome, setChrome] = useState(atStart);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [hlCount, setHlCount] = useState(1);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [sheetH, setSheetH] = useState(0);

  /* ---- progress bar + position saving ---- */
  const barRef = useRef<HTMLDivElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);
  const paintProgress = useCallback((p: number) => {
    if (barRef.current) barRef.current.style.transform = `scaleX(${p})`;
    if (pctRef.current) pctRef.current.textContent = `${Math.floor(p * 100)}%`;
  }, []);
  useLayoutEffect(() => paintProgress(progressRef.current), [paintProgress]);

  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const save = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (!dirty.current) return;
    dirty.current = false;
    updatePosition(work.id, posRef.current, progressRef.current).catch(() => {});
  }, [work.id]);

  const onPosition = useCallback(
    (pos: Pos, progress: number) => {
      posRef.current = pos;
      progressRef.current = progress;
      paintProgress(progress);
      dirty.current = true;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(save, 500);
    },
    [save, paintProgress],
  );

  // We restore the position ourselves; the browser's own scroll restoration would fight it.
  useEffect(() => {
    const prev = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    return () => {
      history.scrollRestoration = prev;
    };
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', save);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [save]);

  /* ---- chrome (top bar) auto-hide ---- */
  const acc = useRef(0);
  const onScrollDelta = useCallback((d: number, offset: number) => {
    if (offset < 48) {
      acc.current = 0;
      setChrome(true);
      return;
    }
    acc.current = Math.sign(d) === Math.sign(acc.current) ? acc.current + d : d;
    if (acc.current > 32) setChrome(false);
    else if (acc.current < -32) setChrome(true);
  }, []);

  /* ---- taps ---- */
  const selAtDown = useRef(false);
  useEffect(() => {
    const onDown = () => {
      const s = window.getSelection();
      selAtDown.current = !!s && !s.isCollapsed && s.toString().trim() !== '';
    };
    window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    return () => window.removeEventListener('pointerdown', onDown, { capture: true });
  }, []);

  const stateRef = useRef({ popup, controlsOpen });
  stateRef.current = { popup, controlsOpen };

  const onTextClick = useCallback((e: ReactMouseEvent) => {
    const sel = window.getSelection();
    if (selAtDown.current || (sel && !sel.isCollapsed && sel.toString().trim() !== '')) return;
    const target = e.target as Element;
    const { popup: cur, controlsOpen: ctl } = stateRef.current;
    const tokEl = target.closest('[data-t]');
    const itemEl = target.closest('[data-index]');
    if (tokEl && itemEl) {
      if (ctl) return; // the controls sheet closes itself on outside clicks
      const block = Number(itemEl.getAttribute('data-index')) - 1;
      const index = Number(tokEl.getAttribute('data-t'));
      if (cur && cur.block === block && cur.index === index) {
        setPopup(null);
      } else {
        setHlCount(1);
        setPopup({ block, index });
      }
      return;
    }
    if (target.closest('a, button, input, label')) return;
    if (cur || ctl) return; // sheet closes itself (outside click)
    setChrome((c) => !c);
  }, []);

  /* ---- popup: keep the tapped word above the sheet (horizontal mode) ---- */
  const adjustedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!popup) {
      adjustedFor.current = null;
      return;
    }
    if (settings.writingMode !== 'horizontal' || sheetH <= 0) return;
    const key = `${popup.block}:${popup.index}`;
    if (adjustedFor.current === key) return;
    adjustedFor.current = key;
    const el = document.querySelector(
      `.rd-list [data-index="${popup.block + 1}"] [data-t="${popup.index}"]`,
    );
    if (!el) return;
    const r = el.getBoundingClientRect();
    const limit = window.innerHeight - sheetH - 16;
    if (r.bottom > limit) window.scrollBy({ top: r.bottom - limit + 8, behavior: 'smooth' });
  }, [popup, sheetH, settings.writingMode]);

  const onCorrect = useCallback(
    (key: string, reading: string | null) => {
      const next = { ...corrections };
      if (reading) next[key] = reading;
      else delete next[key];
      setCorrections(next);
      saveCorrections(work.id, next).catch(() => {});
    },
    [corrections, setCorrections, work.id],
  );

  const hl: Hl | null = popup
    ? { block: popup.block, start: popup.index, end: popup.index + Math.max(1, hlCount) }
    : null;

  const listProps: ListProps = {
    work,
    blocks,
    settings,
    corrections,
    hl,
    metrics,
    posRef,
    onPosition,
    onScrollDelta,
    onTextClick,
    hideUntilRestored: !atStart,
  };

  const closePopup = useCallback(() => setPopup(null), []);
  const closeControls = useCallback(() => setControlsOpen(false), []);
  const ignoreTokens = useCallback((el: Element) => !!el.closest('.rd-list [data-t]'), []);

  return (
    <>
      <div className="rd-safe-top" aria-hidden="true" />
      <div className={`rd-bar ${chrome || controlsOpen ? '' : 'rd-bar-hidden'}`}>
        <a className="rd-iconbtn" href={hrefFor({ name: 'library' })} aria-label="Back to library">
          <BackIcon />
        </a>
        <div className="rd-bar-title">
          <span className="rd-bar-work">{work.title}</span>
          <span className="rd-bar-author">
            {work.author}
            <span className="rd-bar-pct" ref={pctRef} />
          </span>
        </div>
        <button
          type="button"
          className="rd-iconbtn rd-aa"
          aria-label="Reader settings"
          aria-expanded={controlsOpen}
          onClick={() => {
            setPopup(null);
            setControlsOpen((o) => !o);
          }}
        >
          Aa
        </button>
      </div>
      <div className="rd-progress" aria-hidden="true">
        <div className="rd-progress-fill" ref={barRef} />
      </div>

      {settings.writingMode === 'vertical' ? (
        <VerticalList key="v" {...listProps} />
      ) : (
        <WindowList key="h" {...listProps} />
      )}

      <BottomSheet
        open={!!popup}
        onClose={closePopup}
        label="Word lookup"
        ignoreOutside={ignoreTokens}
        onHeight={setSheetH}
        className="rd-sheet"
      >
        {popup && blocks[popup.block] && (
          <WordPopup
            key={`${popup.block}:${popup.index}`}
            tokens={blocks[popup.block].tokens}
            index={popup.index}
            corrections={corrections}
            onCorrect={onCorrect}
            onMatch={setHlCount}
            lookupFn={lookupFn}
          />
        )}
      </BottomSheet>

      <BottomSheet
        open={controlsOpen}
        onClose={closeControls}
        label="Reader settings"
        title="Display"
        className="rd-sheet"
      >
        <ReaderControls settings={settings} onChange={setSettings} />
      </BottomSheet>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Lists                                                               */
/* ------------------------------------------------------------------ */

type ListProps = {
  work: Work;
  blocks: Block[];
  settings: ReaderSettings;
  corrections: Corrections;
  hl: Hl | null;
  metrics: Metrics;
  posRef: RefObject<Pos>;
  onPosition: (pos: Pos, progress: number) => void;
  onScrollDelta: (delta: number, offset: number) => void;
  onTextClick: (e: ReactMouseEvent) => void;
  hideUntilRestored: boolean;
};

// Virtual item indexes: 0 = title page, 1..n = blocks, n + 1 = bibliographic notes.

const SIDE_PAD = 20; // px, keep in sync with --rd-pad in reader.css
const MEASURE_EM = 38; // max line length in em

function headingScale(level?: number) {
  return level === 1 ? 1.5 : level === 3 ? 1.12 : 1.28;
}

/** Rough height (horizontal) or width (vertical) of an item, refined by measurement. */
function makeEstimator(
  blocks: Block[],
  metrics: Metrics,
  s: ReaderSettings,
  lineLength: number,
  biblioLines: number,
) {
  const fs = s.fontSize;
  const line = fs * s.lineHeight;
  const n = blocks.length;
  return (i: number): number => {
    if (i === 0) return 260 + fs * 4;
    if (i === n + 1) return 160 + biblioLines * fs * 0.8 * 1.7;
    const b = blocks[i - 1];
    const chars = metrics.chars[i - 1];
    switch (b.kind) {
      case 'blank':
        return line;
      case 'heading': {
        const k = headingScale(b.level);
        const per = Math.max(1, Math.floor(lineLength / (fs * k)));
        return Math.max(1, Math.ceil(chars / per)) * fs * k * 1.6 + fs * 2.2;
      }
      default: {
        const k = b.kind === 'note' ? 0.85 : 1;
        const avail = lineLength - (b.indent ?? 0) * fs;
        const per = Math.max(1, Math.floor(avail / (fs * k)));
        return Math.max(1, Math.ceil(chars / per)) * line * k;
      }
    }
  };
}

function readPos(v: Virtualizer<Window | HTMLElement, Element>, n: number): Pos {
  const off = Math.max(0, v.scrollOffset ?? 0);
  const item = v.getVirtualItemForOffset(off);
  if (!item || item.index === 0) return { block: 0, offset: 0 };
  if (item.index > n) return { block: Math.max(0, n - 1), offset: 1 };
  const frac = item.size > 0 ? (off - item.start) / item.size : 0;
  return { block: item.index - 1, offset: Math.min(1, Math.max(0, frac)) };
}

function targetFor(v: Virtualizer<Window | HTMLElement, Element>, pos: Pos, n: number): number {
  if (n === 0 || (pos.block <= 0 && pos.offset <= 0)) return 0;
  const idx = Math.min(pos.block, n - 1) + 1;
  v.getOffsetForIndex(idx, 'start'); // refreshes measurementsCache
  const it = v.measurementsCache[idx];
  if (!it) return 0;
  return it.start + Math.min(1, Math.max(0, pos.offset)) * it.size;
}

type Scroller = {
  read: () => number;
  max: () => number;
};

/**
 * Position tracking + exact restore, shared by both lists.
 * Restore: scroll to block start + offset × measured size, re-adjusting every frame until it has
 * been stable for a few frames (measurement settles), or the user touches the screen.
 */
function usePositionSync(
  v: Virtualizer<Window | HTMLElement, Element>,
  props: ListProps,
  scroller: Scroller,
  layoutKey: string,
) {
  const n = props.blocks.length;
  const restoring = useRef(true);
  const lastOffset = useRef<number | null>(null);
  const cancelRef = useRef<() => void>(() => {});
  const [revealed, setRevealed] = useState(!props.hideUntilRestored);
  const p = useRef(props);
  p.current = props;
  const sc = useRef(scroller);
  sc.current = scroller;

  const onChange = useCallback(() => {
    const off = v.scrollOffset ?? 0;
    if (restoring.current) {
      lastOffset.current = off;
      return;
    }
    const { posRef, onPosition, onScrollDelta, metrics } = p.current;
    if (lastOffset.current !== null && off !== lastOffset.current)
      onScrollDelta(off - lastOffset.current, off);
    lastOffset.current = off;
    const pos = readPos(v, n);
    const prev = posRef.current;
    // Pure layout math (no DOM read on every scroll event).
    const rect = v.scrollRect;
    const viewport = (v.options.horizontal ? rect?.width : rect?.height) ?? 0;
    const atEnd = viewport > 0 && off + viewport >= v.getTotalSize() + v.options.scrollMargin - 4;
    if (prev && prev.block === pos.block && Math.abs(prev.offset - pos.offset) < 1e-4 && !atEnd)
      return;
    onPosition(pos, atEnd ? 1 : progressOf(pos, metrics));
  }, [v, n]);

  const restore = useCallback(
    (pos: Pos) => {
      cancelRef.current();
      restoring.current = true;
      let raf = 0;
      let stable = 0;
      let done = false;
      const t0 = performance.now();
      const finish = () => {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        window.removeEventListener('touchstart', stop, true);
        window.removeEventListener('wheel', stop, true);
        window.removeEventListener('keydown', stop, true);
        restoring.current = false;
        lastOffset.current = v.scrollOffset ?? 0;
        setRevealed(true);
      };
      const stop = () => finish();
      const step = () => {
        if (done) return;
        const want = Math.max(0, Math.min(Math.round(targetFor(v, pos, n)), sc.current.max()));
        if (Math.abs(sc.current.read() - want) > 1) {
          v.scrollToOffset(want);
          stable = 0;
        } else {
          stable++;
        }
        if (stable >= 4 || performance.now() - t0 > 2500) finish();
        else raf = requestAnimationFrame(step);
      };
      window.addEventListener('touchstart', stop, { capture: true, passive: true });
      window.addEventListener('wheel', stop, { capture: true, passive: true });
      window.addEventListener('keydown', stop, true);
      cancelRef.current = finish;
      raf = requestAnimationFrame(step);
    },
    [v, n],
  );

  // Initial restore.
  useLayoutEffect(() => {
    restore(p.current.posRef.current ?? { block: 0, offset: 0 });
    return () => cancelRef.current();
  }, [restore]);

  // Re-anchor when the layout changes (font size, spacing, furigana, width).
  const firstKey = useRef(layoutKey);
  useLayoutEffect(() => {
    if (firstKey.current === layoutKey) return;
    firstKey.current = layoutKey;
    // Capture the position and stop tracking *before* re-measuring: measure() notifies
    // synchronously and would otherwise record a position computed from fresh estimates.
    const pos = p.current.posRef.current ?? { block: 0, offset: 0 };
    cancelRef.current();
    restoring.current = true;
    v.measure();
    v.elementsCache.forEach((el) => v.measureElement(el));
    restore(pos);
  }, [layoutKey, v, restore]);

  return { onChange, revealed };
}

function useViewportWidth() {
  const [w, setW] = useState(() => window.innerWidth);
  const [h, setH] = useState(() => window.innerHeight);
  useEffect(() => {
    const on = () => {
      setW(window.innerWidth);
      setH(window.innerHeight);
    };
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return { w, h };
}

/* ---- horizontal: window scrolling ---- */

function WindowList(props: ListProps) {
  const { blocks, metrics, settings, work } = props;
  const n = blocks.length;
  const { w } = useViewportWidth();
  const lineLength = Math.max(
    100,
    Math.min(w - 2 * SIDE_PAD, settings.fontSize * MEASURE_EM),
  );
  const biblioLines = useMemo(() => work.biblio.split('\n').length, [work.biblio]);
  const estimate = useMemo(
    () => makeEstimator(blocks, metrics, settings, lineLength, biblioLines),
    [blocks, metrics, settings, lineLength, biblioLines],
  );

  const changeRef = useRef<() => void>(() => {});
  const v = useWindowVirtualizer({
    count: n + 2,
    estimateSize: estimate,
    overscan: 6,
    onChange: () => changeRef.current(),
  }) as unknown as Virtualizer<Window | HTMLElement, Element>;

  const scroller = useMemo<Scroller>(
    () => ({
      read: () => window.scrollY,
      max: () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
    }),
    [],
  );
  const layoutKey = `${settings.fontSize}|${settings.lineHeight}|${settings.furigana}|${w}`;
  const { onChange, revealed } = usePositionSync(v, props, scroller, layoutKey);
  changeRef.current = onChange;

  const items = v.getVirtualItems();
  return (
    <main
      className={`rd-list ${revealed ? '' : 'rd-list-hidden'}`}
      lang="ja"
      style={{ height: v.getTotalSize() }}
      onClick={props.onTextClick}
    >
      {items.map((it) => (
        <div
          key={it.key}
          data-index={it.index}
          ref={v.measureElement}
          className="rd-item"
          style={{ transform: `translateY(${it.start}px)` }}
        >
          <ItemContent index={it.index} {...props} />
        </div>
      ))}
    </main>
  );
}

/* ---- vertical (vertical-rl): element scroller, horizontal RTL virtualisation ---- */

function VerticalList(props: ListProps) {
  const { blocks, metrics, settings, work } = props;
  const n = blocks.length;
  const { w, h } = useViewportWidth();
  const scrollRef = useRef<HTMLDivElement>(null);
  // Column length: viewport height minus the reserved top (bar) and bottom areas.
  const lineLength = Math.max(100, h - 56 - 48 - 2 * settings.fontSize);
  const biblioLines = useMemo(() => work.biblio.split('\n').length, [work.biblio]);
  const estimate = useMemo(
    () => makeEstimator(blocks, metrics, settings, lineLength, biblioLines),
    [blocks, metrics, settings, lineLength, biblioLines],
  );

  const changeRef = useRef<() => void>(() => {});
  const v = useVirtualizer({
    count: n + 2,
    estimateSize: estimate,
    overscan: 6,
    horizontal: true,
    isRtl: true,
    getScrollElement: () => scrollRef.current,
    // Items are vertical-rl, so their logical inline size is the physical height: measure width.
    measureElement: (el) => (el as HTMLElement).offsetWidth,
    onChange: () => changeRef.current(),
  }) as unknown as Virtualizer<Window | HTMLElement, Element>;

  const scroller = useMemo<Scroller>(
    () => ({
      read: () => -(scrollRef.current?.scrollLeft ?? 0),
      max: () => {
        const el = scrollRef.current;
        return el ? Math.max(0, el.scrollWidth - el.clientWidth) : 0;
      },
    }),
    [],
  );
  const layoutKey = `${settings.fontSize}|${settings.lineHeight}|${settings.furigana}|${w}|${h}`;
  const { onChange, revealed } = usePositionSync(v, props, scroller, layoutKey);
  changeRef.current = onChange;

  // Desktop: map vertical wheel movement to horizontal (right-to-left) scrolling.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft -= e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const items = v.getVirtualItems();
  return (
    <div
      ref={scrollRef}
      className={`rd-vscroll ${revealed ? '' : 'rd-list-hidden'}`}
      onClick={props.onTextClick}
    >
      <main className="rd-list rd-vlist" lang="ja" style={{ width: v.getTotalSize() }}>
        {items.map((it) => (
          <div
            key={it.key}
            data-index={it.index}
            ref={v.measureElement}
            className="rd-item"
            style={{ transform: `translateX(${-it.start}px)` }}
          >
            <ItemContent index={it.index} {...props} />
          </div>
        ))}
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Item content                                                        */
/* ------------------------------------------------------------------ */

function ItemContent({
  index,
  work,
  blocks,
  settings,
  corrections,
  hl,
}: ListProps & { index: number }) {
  const n = blocks.length;
  if (index === 0) return <FrontMatter work={work} />;
  if (index === n + 1) return <EndMatter work={work} />;
  const b = blocks[index - 1];
  const mine = hl && hl.block === index - 1 ? hl : null;
  return (
    <BlockView
      block={b}
      furigana={settings.furigana}
      corrections={corrections}
      hlStart={mine ? mine.start : -1}
      hlEnd={mine ? mine.end : -1}
    />
  );
}

const BlockView = memo(function BlockView({
  block,
  furigana,
  corrections,
  hlStart,
  hlEnd,
}: {
  block: Block;
  furigana: ReaderSettings['furigana'];
  corrections: Corrections;
  hlStart: number;
  hlEnd: number;
}) {
  const style: CSSProperties | undefined =
    block.indent && block.indent > 0 ? { paddingInlineStart: `${block.indent}em` } : undefined;
  if (block.kind === 'blank') return <div className="rd-b rd-blank" aria-hidden="true" />;
  const content = (
    <RubyText
      block={block}
      furigana={furigana}
      corrections={corrections}
      hlStart={hlStart}
      hlEnd={hlEnd}
    />
  );
  if (block.kind === 'heading') {
    const level = block.level ?? 2;
    return (
      <div className={`rd-b rd-h rd-h${level}`} role="heading" aria-level={level + 1} style={style}>
        {content}
      </div>
    );
  }
  const cls =
    block.kind === 'note' ? 'rd-b rd-note' : block.kind === 'indent' ? 'rd-b rd-p rd-indent' : 'rd-b rd-p';
  return (
    <div className={cls} style={style}>
      {content}
    </div>
  );
});

const FrontMatter = memo(function FrontMatter({ work }: { work: Work }) {
  return (
    <header className="rd-front">
      <h1 className="rd-title">{work.title}</h1>
      <p className="rd-author">{work.author}</p>
      {work.translator && <p className="rd-author rd-translator">{work.translator}</p>}
    </header>
  );
});

const EndMatter = memo(function EndMatter({ work }: { work: Work }) {
  return (
    <footer className="rd-end">
      <div className="rd-end-mark" aria-hidden="true">
        ◇
      </div>
      {work.biblio && (
        <div className="rd-biblio">
          {work.biblio.split('\n').map((line, i) => (
            <div key={i} className="rd-biblio-line">
              {line || ' '}
            </div>
          ))}
        </div>
      )}
      <a className="rd-button rd-end-back" href={hrefFor({ name: 'library' })}>
        Back to library
      </a>
    </footer>
  );
});

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M15 5l-7 7 7 7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}
