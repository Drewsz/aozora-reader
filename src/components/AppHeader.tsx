// OWNER: shell agent. Sticky top bar for the app-shell screens (safe-area aware).
import type { ReactNode } from 'react';
import { IconBack } from './Icons';

export default function AppHeader({
  title,
  back,
  actions,
  brand = false,
}: {
  title: ReactNode;
  /** Back link shown at the leading edge. */
  back?: { href: string; label: string };
  actions?: ReactNode;
  /** Large serif brand title (Library). */
  brand?: boolean;
}) {
  return (
    <header className={`app-header${brand ? ' app-header--brand' : ''}`}>
      <div className="app-header__inner">
        <div className="app-header__lead">
          {back && (
            <a className="header-back" href={back.href}>
              <IconBack />
              <span>{back.label}</span>
            </a>
          )}
        </div>
        <h1 className="app-header__title">{title}</h1>
        <div className="app-header__actions">{actions}</div>
      </div>
    </header>
  );
}

export function IconButton({
  label,
  children,
  onClick,
  href,
  className = '',
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  href?: string;
  className?: string;
}) {
  if (href) {
    return (
      <a className={`icon-btn ${className}`} href={href} aria-label={label} title={label}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" className={`icon-btn ${className}`} onClick={onClick} aria-label={label} title={label}>
      {children}
    </button>
  );
}
