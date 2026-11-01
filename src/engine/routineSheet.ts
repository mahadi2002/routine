/**
 * The week as a UIU routine sheet: days across, the usual time slots down, each class in its slot.
 * Pure: no UI or storage imports. Classes outside every usual slot get rows of their own, so nothing is dropped.
 */
import { hmToMinutes, WEEK, weekdayOf } from './dates';
import { THEORY_SLOTS, type Slot } from './slots';
import type { ClassOccurrence, Course, HM, ISODate, Weekday } from './types';

export interface SheetCell {
  courseId: string;
  code: string;
  section: string;
  room?: string;
  start: HM;
  end: HM;
  /** How many slot rows the class covers (a lab covers two theory slots). */
  rows: number;
  /** For a dated week: the occurrence it came from (makeup, moved…). */
  occurrence?: ClassOccurrence;
}

export interface Sheet<C extends string> {
  columns: C[];
  /** The slot rows, in time order. */
  slots: Slot[];
  /** cells[column][slot]: the class starting in that slot, or null. A class covering two rows is in the first. */
  cells: (SheetCell | null)[][];
}

type Entry<C> = Omit<SheetCell, 'rows'> & { col: C };

const overlaps = (a: Slot, b: Slot) => hmToMinutes(a.start) < hmToMinutes(b.end) && hmToMinutes(b.start) < hmToMinutes(a.end);

/** Lays classes out on the usual slots (only the ones in use) plus rows for times outside all of them. */
export function layoutSheet<C extends string>(columns: C[], entries: readonly Entry<C>[]): Sheet<C> {
  const slots: Slot[] = THEORY_SLOTS.filter((slot) => entries.some((e) => overlaps(slot, e)));
  for (const e of entries) {
    if (!THEORY_SLOTS.some((slot) => overlaps(slot, e)) && !slots.some((x) => x.start === e.start && x.end === e.end)) slots.push({ start: e.start, end: e.end });
  }
  slots.sort((a, b) => hmToMinutes(a.start) - hmToMinutes(b.start));
  const cells = columns.map(() => slots.map((): SheetCell | null => null));
  for (const { col, ...cell } of entries) {
    const ci = columns.indexOf(col);
    const covered = slots.map((slot, i) => (overlaps(slot, cell) ? i : -1)).filter((i) => i >= 0);
    const first = covered[0];
    if (ci < 0 || first === undefined || cells[ci]![first]) continue;
    cells[ci]![first] = { ...cell, rows: covered.length };
  }
  return { columns, slots, cells };
}

/** The standing routine from each course's class times: Saturday to Thursday, Friday only when used. */
export function routineSheet(courses: readonly Pick<Course, 'id' | 'code' | 'section' | 'sessions' | 'hidden'>[]): Sheet<Weekday> & { days: Weekday[] } {
  const entries = courses
    .filter((c) => !c.hidden)
    .flatMap((c) => c.sessions.flatMap((s) => s.days.map((col) => ({ col, courseId: c.id, code: c.code, section: c.section, room: s.room || undefined, start: s.start, end: s.end }))));
  const days = WEEK.filter((d) => d !== 'FRI' || entries.some((e) => e.col === 'FRI'));
  return { ...layoutSheet(days, entries), days };
}

/**
 * A dated week: the classes that actually happen on each date (holidays removed, makeups added), laid out
 * on the same slots. Friday is shown only when something is on it.
 */
export function weekSheet(
  dates: readonly ISODate[],
  occurrences: readonly ClassOccurrence[],
  courses: ReadonlyMap<string, Pick<Course, 'code' | 'section' | 'hidden'>>,
): Sheet<ISODate> {
  const inWeek = occurrences.filter((o) => dates.includes(o.date) && courses.has(o.courseId) && !courses.get(o.courseId)!.hidden);
  const columns = dates.filter((d) => weekdayOf(d) !== 'FRI' || inWeek.some((o) => o.date === d));
  const entries = inWeek.map((o) => {
    const c = courses.get(o.courseId)!;
    return { col: o.date, courseId: o.courseId, code: c.code, section: c.section, room: o.room || undefined, start: o.start, end: o.end, occurrence: o };
  });
  return layoutSheet(columns, entries);
}
