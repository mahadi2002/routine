import { useCallback, useSyncExternalStore } from 'react';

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

export type Route =
  | 'today'
  | 'week'
  | 'month'
  | 'trimester'
  | 'courses'
  /** One course: `#/courses/<id>`. */
  | 'course'
  | 'tasks'
  | 'profile'
  | 'developer'
  | 'calculator'
  | 'marks'
  | 'export'
  | 'settings'
  | 'search'
  | 'privacy'
  | 'terms'
  | 'admin'
  /** The student's feedback and bug reports, with the team's replies. */
  | 'reports'
  /** Degree audit, next-term planner, retakes and the graduation checklist. */
  | 'degree';
const ROUTES: readonly Route[] = ['today', 'week', 'month', 'trimester', 'courses', 'tasks', 'profile', 'developer', 'calculator', 'marks', 'export', 'settings', 'search', 'privacy', 'terms', 'admin', 'reports', 'degree'];

/** Pages anyone can open without signing in. */
export const PUBLIC_ROUTES: readonly Route[] = ['privacy', 'terms', 'developer'];

/** The views behind the single "Calendar" nav item. */
export const CALENDAR_VIEWS = ['week', 'month', 'trimester'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];
export const isCalendarView = (r: Route): r is CalendarView => (CALENDAR_VIEWS as readonly Route[]).includes(r);

const LAST_VIEW = 'routine-calendar-view';
/** The calendar view this device used last (Calendar opens on it). */
export function lastCalendarView(): CalendarView {
  try {
    const v = localStorage.getItem(LAST_VIEW) as CalendarView | null;
    if (v && (CALENDAR_VIEWS as readonly string[]).includes(v)) return v;
  } catch {
    // Storage blocked: fall back to the week.
  }
  return 'week';
}
export function rememberCalendarView(v: CalendarView) {
  try {
    localStorage.setItem(LAST_VIEW, v);
  } catch {
    // Not remembered; harmless.
  }
}

function readHash(): Route {
  const h = location.hash.replace(/^#\/?/, '').split('@')[0]!;
  // Older links: #/downloads is now Export; Day and Agenda became the Week sheet; #/calendar opens the last-used view.
  if (h === 'downloads') return 'export';
  if (h === 'day' || h === 'agenda') return 'week';
  if (h === 'calendar') return lastCalendarView();
  if (h.startsWith('courses/') && h.length > 'courses/'.length) return 'course';
  return (ROUTES as readonly string[]).includes(h) ? (h as Route) : 'today';
}

function subscribeHash(cb: () => void) {
  addEventListener('hashchange', cb);
  return () => removeEventListener('hashchange', cb);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribeHash, readHash, () => 'today');
}

/** The course id in `#/courses/<id>`, or undefined. */
export function routeCourseId(): string | undefined {
  const m = /^#\/?courses\/(.+)$/.exec(location.hash);
  return m ? decodeURIComponent(m[1]!) : undefined;
}

export function useCourseId(): string | undefined {
  return useSyncExternalStore(subscribeHash, routeCourseId, () => undefined);
}

export const courseHref = (id: string) => `#/courses/${encodeURIComponent(id)}`;

/** The part of a page a link points at: `#/degree@dg-plan`. */
export function routeSection(): string | undefined {
  return location.hash.split('@')[1] || undefined;
}
export function useSection(): string | undefined {
  return useSyncExternalStore(subscribeHash, routeSection, () => undefined);
}

export function go(route: Route) {
  location.hash = `#/${route}`;
}

