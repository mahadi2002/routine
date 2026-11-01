/**
 * The week as a UIU routine sheet: weekdays across, the usual time slots down, each course in its slot.
 * Pure: no UI or storage imports. Sessions at unusual times get their own rows, so nothing is dropped.
 */
import { hmToMinutes, WEEK } from './dates';
import { THEORY_SLOTS, type Slot } from './slots';
import type { Course, HM, Weekday } from './types';

export interface SheetCell {
  courseId: string;
  code: string;
  section: string;
  room?: string;
  start: HM;
  end: HM;
  /** How many slot rows the class covers (a lab covers two theory slots). */
  rows: number;
}

export interface RoutineSheet {
  /** Saturday-first weekdays that have at least one class (Friday only when it has one). */
  days: Weekday[];
  /** The slot rows, in time order. */
  slots: Slot[];
  /** cells[dayIndex][slotIndex]: the class starting in that slot, or null. A class covering two rows is in the first. */
  cells: (SheetCell | null)[][];
}

const overlaps = (a: Slot, b: Slot) => hmToMinutes(a.start) < hmToMinutes(b.end) && hmToMinutes(b.start) < hmToMinutes(a.end);

export function routineSheet(courses: readonly Pick<Course, 'id' | 'code' | 'section' | 'sessions' | 'hidden'>[]): RoutineSheet {
  const sessions = courses.filter((c) => !c.hidden).flatMap((c) => c.sessions.flatMap((s) => s.days.map((day) => ({ course: c, day, s }))));

  // The usual slots that are used, plus rows for times outside all of them (an evening class at 18:00).
  const slots: Slot[] = THEORY_SLOTS.filter((slot) => sessions.some(({ s }) => overlaps(slot, s)));
  for (const { s } of sessions) {
    if (!THEORY_SLOTS.some((slot) => overlaps(slot, s)) && !slots.some((x) => x.start === s.start && x.end === s.end)) slots.push({ start: s.start, end: s.end });
  }
  slots.sort((a, b) => hmToMinutes(a.start) - hmToMinutes(b.start));

  const days = WEEK.filter((d) => d !== 'FRI' || sessions.some((x) => x.day === 'FRI'));
  const cells = days.map(() => slots.map((): SheetCell | null => null));
  for (const { course, day, s } of sessions) {
    const di = days.indexOf(day);
    const covered = slots.map((slot, i) => (overlaps(slot, s) ? i : -1)).filter((i) => i >= 0);
    const first = covered[0];
    if (di < 0 || first === undefined || cells[di]![first]) continue;
    cells[di]![first] = { courseId: course.id, code: course.code, section: course.section, room: s.room || undefined, start: s.start, end: s.end, rows: covered.length };
  }
  return { days, slots, cells };
}
