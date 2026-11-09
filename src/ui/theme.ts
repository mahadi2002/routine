import { useSyncExternalStore } from 'react';

/** Light, dark, or whatever the device uses. */
export type Theme = 'system' | 'light' | 'dark';

const KEY = 'routine-theme';
/** Browser chrome colour per theme: the page's own paper or board. */
const CHROME = { light: '#fbfbfb', dark: '#14171c' } as const;
const listeners = new Set<() => void>();
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

export function readTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

/** Paints the page for a theme; `index.html` does the same before the first paint. */
function paint(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && systemDark());
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', CHROME[dark ? 'dark' : 'light']);
}

export function applyTheme(t: Theme) {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* storage blocked: the theme still applies for this visit */
  }
  // A soft fade rather than a flash of brightness, unless motion is reduced.
  const fade = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
  if (fade && !matchMedia('(prefers-reduced-motion: reduce)').matches) fade.call(document, () => paint(t));
  else paint(t);
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The chosen theme, shared by the top bar and Settings. */
export function useTheme(): [Theme, (t: Theme) => void] {
  return [useSyncExternalStore(subscribe, readTheme), applyTheme];
}

// "System" follows the device when it switches between light and dark.
if (typeof window !== 'undefined') {
  paint(readTheme());
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => readTheme() === 'system' && paint('system'));
}
