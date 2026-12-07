// Minimal hash router (GitHub Pages friendly).
// Routes: #/  #/add  #/read/<authorId>/<file>  #/settings  #/about
import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'library' }
  | { name: 'add'; url?: string }
  | { name: 'read'; id: string }
  | { name: 'settings' }
  | { name: 'about' };

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  const [path, query = ''] = h.split('?');
  if (path === 'add') {
    const url = new URLSearchParams(query).get('url') ?? undefined;
    return { name: 'add', url };
  }
  if (path.startsWith('read/')) return { name: 'read', id: decodeURIComponent(path.slice(5)) };
  if (path === 'settings') return { name: 'settings' };
  if (path === 'about') return { name: 'about' };
  return { name: 'library' };
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'library':
      return '#/';
    case 'add':
      return route.url ? `#/add?url=${encodeURIComponent(route.url)}` : '#/add';
    case 'read':
      return `#/read/${route.id}`;
    case 'settings':
      return '#/settings';
    case 'about':
      return '#/about';
  }
}

export function navigate(route: Route, opts: { replace?: boolean } = {}) {
  const href = hrefFor(route);
  if (opts.replace) location.replace(href);
  else location.hash = href.slice(1);
}

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseHash(hash);
}
