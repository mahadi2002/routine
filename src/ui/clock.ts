/**
 * One Dhaka clock for the whole app, ticking on each minute boundary. The date and the time come from the same reading,
 * so just after midnight Today never shows the new time beside yesterday's date (two separate timers used to disagree
 * for up to a minute).
 */
import { useSyncExternalStore } from 'react';
import { nowHMInDhaka, todayInDhaka } from '../engine/dates';
import type { HM, ISODate } from '../engine/types';

export interface Clock {
  date: ISODate;
  time: HM;
}

const read = (): Clock => {
  const now = new Date();
  return { date: todayInDhaka(now), time: nowHMInDhaka(now) };
};

let current = read();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function tick() {
  const next = read();
  if (next.date !== current.date || next.time !== current.time) {
    current = next;
    for (const l of listeners) l();
  }
}

function schedule() {
  // Just after the next minute starts.
  timer = setTimeout(() => {
    tick();
    schedule();
  }, 60_000 - (Date.now() % 60_000) + 50);
}

/** A phone that slept missed its ticks: catch up as soon as the page is shown again. */
const onVisible = () => document.visibilityState === 'visible' && tick();

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    tick();
    schedule();
    document.addEventListener('visibilitychange', onVisible);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
}

export const useClock = (): Clock => useSyncExternalStore(subscribe, () => current);
