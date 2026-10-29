import { useCallback, useEffect, useSyncExternalStore } from 'react';

export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const m = matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => false);
}

/** Layout tiers from PLAN.md "Responsive design". */
export function useLayout(): 'phone' | 'tablet' | 'desktop' {
  const tablet = useMedia('(min-width: 640px)');
  const desktop = useMedia('(min-width: 1024px)');
  return desktop ? 'desktop' : tablet ? 'tablet' : 'phone';
}

export type Route = 'today' | 'week' | 'month' | 'agenda' | 'trimester' | 'courses' | 'tasks' | 'downloads' | 'settings' | 'search' | 'privacy' | 'admin';
const ROUTES: readonly Route[] = ['today', 'week', 'month', 'agenda', 'trimester', 'courses', 'tasks', 'downloads', 'settings', 'search', 'privacy', 'admin'];

function readHash(): Route {
  const h = location.hash.replace(/^#\/?/, '') as Route;
  return ROUTES.includes(h) ? h : 'today';
}

function subscribeHash(cb: () => void) {
  addEventListener('hashchange', cb);
  return () => removeEventListener('hashchange', cb);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribeHash, readHash, () => 'today');
}

export function go(route: Route) {
  location.hash = `#/${route}`;
}

export function useEscape(onEscape: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onEscape();
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  }, [onEscape, active]);
}
