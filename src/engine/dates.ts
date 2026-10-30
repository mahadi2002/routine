import type { HM, ISODate, Weekday } from './types';

/** Bangladesh week order: Saturday first. */
export const WEEK: readonly Weekday[] = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'];

/** `Date.getUTCDay()` index → weekday. */
const BY_JS_DAY: readonly Weekday[] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const WEEKDAY_SHORT: Record<Weekday, string> = {
  SAT: 'Sat',
  SUN: 'Sun',
  MON: 'Mon',
  TUE: 'Tue',
  WED: 'Wed',
  THU: 'Thu',
  FRI: 'Fri',
};

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isISODate(s: unknown): s is ISODate {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!;
}

export function isHM(s: unknown): s is HM {
  return typeof s === 'string' && HM_RE.test(s);
}

/** Date-only values are handled as UTC midnight so no local time zone can shift them. */
export function toUTC(d: ISODate): Date {
  const m = ISO_RE.exec(d);
  if (!m) throw new Error(`Invalid date: ${d}`);
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
}

export function fromUTC(d: Date): ISODate {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(d: ISODate, n: number): ISODate {
  const x = toUTC(d);
  x.setUTCDate(x.getUTCDate() + n);
  return fromUTC(x);
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(a).getTime() - toUTC(b).getTime()) / 86_400_000);
}

export function weekdayOf(d: ISODate): Weekday {
  return BY_JS_DAY[toUTC(d).getUTCDay()]!;
}

export function jsDayOf(w: Weekday): number {
  return BY_JS_DAY.indexOf(w);
}

/** Inclusive range check. */
export function inRange(d: ISODate, start: ISODate, end: ISODate = start): boolean {
  return d >= start && d <= end;
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a < b ? a : b;
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a > b ? a : b;
}

export function eachDay(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** The Saturday that starts the week containing `d`. */
export function startOfWeek(d: ISODate): ISODate {
  return addDays(d, -WEEK.indexOf(weekdayOf(d)));
}

export function startOfMonth(d: ISODate): ISODate {
  return `${d.slice(0, 7)}-01`;
}

export function addMonths(d: ISODate, n: number): ISODate {
  const x = toUTC(startOfMonth(d));
  x.setUTCMonth(x.getUTCMonth() + n);
  return fromUTC(x);
}

export function endOfMonth(d: ISODate): ISODate {
  return addDays(addMonths(d, 1), -1);
}

/** Today in Asia/Dhaka (UTC+6, no DST), whatever the device's zone is. */
export function todayInDhaka(now: Date = new Date()): ISODate {
  return fromUTC(new Date(now.getTime() + 6 * 3_600_000));
}

/** Current `HH:mm` in Asia/Dhaka. */
export function nowHMInDhaka(now: Date = new Date()): HM {
  const d = new Date(now.getTime() + 6 * 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function hmToMinutes(t: HM): number {
  const [h, m] = t.split(':');
  return Number(h) * 60 + Number(m);
}

export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Tue, 27 Oct 2026" style labels. */
export function formatDate(d: ISODate, opts: { weekday?: boolean; year?: boolean } = {}): string {
  const x = toUTC(d);
  const parts = [`${x.getUTCDate()} ${MONTH_SHORT[x.getUTCMonth()]}`];
  if (opts.year) parts[0] += ` ${x.getUTCFullYear()}`;
  return opts.weekday ? `${WEEKDAY_SHORT[weekdayOf(d)]}, ${parts[0]}` : parts[0]!;
}

export function formatMonth(d: ISODate): string {
  const x = toUTC(d);
  return `${MONTH_SHORT[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
}

export function formatRange(start: ISODate, end?: ISODate): string {
  if (!end || end === start) return formatDate(start, { weekday: true });
  return `${formatDate(start)} – ${formatDate(end)}`;
}

/** 12-hour label, e.g. "8:30 AM". */
export function formatTime(t: HM): string {
  const mins = hmToMinutes(t);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h < 12 ? 'AM' : 'PM';
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function timesOverlap(aStart: HM, aEnd: HM, bStart: HM, bEnd: HM): boolean {
  return hmToMinutes(aStart) < hmToMinutes(bEnd) && hmToMinutes(bStart) < hmToMinutes(aEnd);
}
