// Non-modal slide-up sheet: max ~50% of the viewport, scrollable, safe-area aware.
// Closes on the close button, Escape, or a click outside it (clicks for which `ignoreOutside`
// returns true are left to the caller, e.g. tapping another word switches the popup instead).
// There is no backdrop, so the page behind keeps scrolling.
import { useEffect, useRef, useState, type ReactNode } from 'react';

type Props = {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog. */
  label: string;
  /** Optional visible heading; shown in a header row next to the close button. */
  title?: string;
  children: ReactNode;
  /** Outside clicks on elements for which this returns true do not close the sheet. */
  ignoreOutside?: (target: Element) => boolean;
  className?: string;
  /** Reports the sheet's rendered height (px) while open, 0 when closed. */
  onHeight?: (h: number) => void;
};

const EXIT_MS = 160;

export default function BottomSheet({
  open,
  onClose,
  label,
  title,
  children,
  ignoreOutside,
  className,
  onHeight,
}: Props) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const closing = !open && mounted;
  const ref = useRef<HTMLDivElement>(null);
  const lastChildren = useRef<ReactNode>(children);
  if (open) lastChildren.current = children;

  const cbs = useRef({ onClose, ignoreOutside, onHeight });
  cbs.current = { onClose, ignoreOutside, onHeight };

  // Exit animation, then unmount.
  useEffect(() => {
    if (open || !mounted) return;
    const t = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(t);
  }, [open, mounted]);

  // Escape + outside click (registered after the opening click has finished dispatching).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cbs.current.onClose();
    };
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || !ref.current) return;
      if (ref.current.contains(target)) return;
      if (!target.isConnected) return; // removed by a re-render inside the sheet
      if (cbs.current.ignoreOutside?.(target)) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim()) return;
      cbs.current.onClose();
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setTimeout(() => document.addEventListener('click', onDocClick), 0);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
      document.removeEventListener('click', onDocClick);
    };
  }, [open]);

  // Height reporting.
  useEffect(() => {
    const el = ref.current;
    if (!mounted || !el) {
      cbs.current.onHeight?.(0);
      return;
    }
    if (typeof ResizeObserver === 'undefined') {
      cbs.current.onHeight?.(el.offsetHeight);
      return;
    }
    const ro = new ResizeObserver(() => cbs.current.onHeight?.(closing ? 0 : el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [mounted, closing]);

  if (!mounted) return null;
  return (
    <div
      ref={ref}
      className={`bs ${closing ? 'bs-closing' : ''} ${className ?? ''}`}
      role="dialog"
      aria-modal="false"
      aria-label={label}
    >
      <div className="bs-grip" aria-hidden="true" />
      {title ? (
        <div className="bs-head">
          <h2 className="bs-title">{title}</h2>
          <CloseButton onClose={onClose} />
        </div>
      ) : (
        <CloseButton onClose={onClose} floating />
      )}
      <div className="bs-body">{open ? children : lastChildren.current}</div>
    </div>
  );
}

function CloseButton({ onClose, floating }: { onClose: () => void; floating?: boolean }) {
  return (
    <button
      type="button"
      className={`bs-close ${floating ? 'bs-close-floating' : ''}`}
      aria-label="Close"
      onClick={() => onClose()}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M6 6l12 12M18 6L6 18"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    </button>
  );
}
