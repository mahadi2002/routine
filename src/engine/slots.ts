/**
 * UIU's usual class times and day pairs, offered as one-tap choices when adding a course. Pure: no UI or
 * storage imports. Times are the undergraduate slots printed on registration slips: 80-minute theory
 * classes with a minute between them; a lab takes two theory slots back to back.
 */
import type { HM, Weekday } from './types';

export interface Slot {
  start: HM;
  end: HM;
}

export const THEORY_SLOTS: readonly Slot[] = [
  { start: '08:30', end: '09:50' },
  { start: '09:51', end: '11:10' },
  { start: '11:11', end: '12:30' },
  { start: '12:31', end: '13:50' },
  { start: '13:51', end: '15:10' },
  { start: '15:11', end: '16:30' },
  { start: '16:31', end: '17:50' },
];

/** Two theory slots back to back, from the first, third and fifth slots: 08:30–11:10, 11:11–13:50, 13:51–16:30. */
export const LAB_SLOTS: readonly Slot[] = [0, 2, 4].map((i) => ({ start: THEORY_SLOTS[i]!.start, end: THEORY_SLOTS[i + 1]!.end }));

/** Theory courses meet twice a week on these pairs. */
export const DAY_PAIRS: readonly (readonly [Weekday, Weekday])[] = [
  ['SAT', 'TUE'],
  ['SUN', 'WED'],
  ['MON', 'THU'],
];

export function sameSlot(a: Slot, b: Slot): boolean {
  return a.start === b.start && a.end === b.end;
}

export function sameDays(a: readonly Weekday[], b: readonly Weekday[]): boolean {
  return a.length === b.length && a.every((d) => b.includes(d));
}
