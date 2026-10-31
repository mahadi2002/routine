/**
 * Warm words: greetings, the term week, the term at a glance, and reward messages when work is done.
 * Pure: no UI or storage imports. The voice is a warm senior: plain, encouraging, no slang, no emoji.
 */
import { diffDays, startOfWeek } from './dates';
import type { CalendarVersion, HM, ISODate } from './types';

/** "Good morning" before noon, "Good afternoon" until 5 pm, then "Good evening" (Dhaka time). */
export function greeting(now: HM): string {
  const h = Number(now.slice(0, 2));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const s = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
}

/** Which teaching week today is in (weeks start on Saturday), or undefined outside the term. */
export function termWeek(v: Pick<CalendarVersion, 'classesStart' | 'classesEnd'>, today: ISODate): { week: number; of: number } | undefined {
  if (today < v.classesStart || today > v.classesEnd) return undefined;
  const first = startOfWeek(v.classesStart);
  const week = Math.floor(diffDays(today, first) / 7) + 1;
  const of = Math.floor(diffDays(v.classesEnd, first) / 7) + 1;
  return { week, of };
}

export interface TermGlance {
  classesStart: ISODate;
  classesEnd: ISODate;
  weeks: number;
  mid?: { start: ISODate; end: ISODate };
  final?: { start: ISODate; end: ISODate };
  holidays: number;
  makeupDays: number;
}

/** The term in a few facts, for the first-run preview. */
export function termGlance(v: CalendarVersion): TermGlance {
  const window = (exam: 'MID' | 'FINAL') => {
    const r = v.rules.find((x) => x.type === 'EXAM_WINDOW' && x.exam === exam);
    return r && r.type === 'EXAM_WINDOW' ? { start: r.start, end: r.end ?? r.start } : undefined;
  };
  return {
    classesStart: v.classesStart,
    classesEnd: v.classesEnd,
    weeks: termWeek(v, v.classesEnd)!.of,
    mid: window('MID'),
    final: window('FINAL'),
    holidays: v.rules.filter((r) => r.type === 'HOLIDAY').length,
    makeupDays: v.rules.filter((r) => r.type === 'MAKEUP_DAY').length,
  };
}

/** When work was finished relative to its due date. */
export type Timing = 'early' | 'onTime' | 'late' | 'undated';

export function timingOf(due: ISODate | undefined, doneOn: ISODate): Timing {
  if (!due) return 'undated';
  return doneOn < due ? 'early' : doneOn === due ? 'onTime' : 'late';
}

export interface Completion {
  due?: ISODate;
  /** The day it was marked done (Dhaka). */
  doneOn: ISODate;
}

/**
 * Finished work in a row that was not late, counting back from the latest. Undated work neither counts
 * nor breaks the run.
 */
export function onTimeStreak(done: readonly Completion[]): number {
  let n = 0;
  for (const c of [...done].sort((a, b) => b.doneOn.localeCompare(a.doneOn))) {
    const t = timingOf(c.due, c.doneOn);
    if (t === 'late') break;
    if (t !== 'undated') n++;
  }
  return n;
}

const LINES: Record<Timing, readonly string[]> = {
  early: ['{what}, done {early}. That is how good terms are built.', '{what}, finished {early}. Future you says thank you.', '{what}, done {early}. Nicely ahead.'],
  onTime: ['{what}, done right on time. Well done.', '{what}, ticked off on the day. Good work.', '{what}, done. One less thing on your mind.'],
  late: ['{what}, done, a little late. It still counts, so keep going.', '{what}, done. Late is better than never. On to the next one.'],
  undated: ['{what}, done. One less thing on your mind.', '{what}, ticked off. Nice work.'],
};

/** A short, warm note for finished work. `seed` picks the wording, so it varies but stays testable. */
export function rewardMessage(what: string, due: ISODate | undefined, doneOn: ISODate, streak: number, seed: number): string {
  const t = timingOf(due, doneOn);
  const lines = LINES[t];
  const days = due ? diffDays(due, doneOn) : 0;
  const early = days === 1 ? 'a day early' : `${days} days early`;
  let msg = lines[Math.abs(seed) % lines.length]!.replace('{what}', what).replace('{early}', early);
  if (t !== 'late' && streak >= 3) msg += ` That is ${streak} on time in a row.`;
  return msg;
}

/** A stable number from a string (an item id), for `rewardMessage`'s seed. */
export function seedOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
