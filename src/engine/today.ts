import { attendanceStats, type AttendanceStats } from './attendance';
import type { AgendaItem } from './agenda';
import { addDays, diffDays, hmToMinutes } from './dates';
import type { ClassLog, ClassOccurrence, Course, HM, ISODate } from './types';

/**
 * The next class still to come: later today (not yet ended), else the first one on a later date.
 * `inProgress` is true when it has started but not ended.
 */
export function nextClass(
  occurrences: readonly ClassOccurrence[],
  today: ISODate,
  now: HM,
): { occurrence: ClassOccurrence; inProgress: boolean } | undefined {
  let best: ClassOccurrence | undefined;
  for (const o of occurrences) {
    if (o.date < today || (o.date === today && o.end <= now)) continue;
    if (!best || o.date < best.date || (o.date === best.date && o.start < best.start)) best = o;
  }
  if (!best) return undefined;
  return { occurrence: best, inProgress: best.date === today && best.start <= now };
}

/** Where a class happens. Makeup-day classes are held online, so the usual room does not apply. */
export function classPlace(o: Pick<ClassOccurrence, 'isMakeup' | 'room'>): string | undefined {
  return o.isMakeup ? 'Online' : o.room || undefined;
}

/** "in 1 h 5 min", "in 20 min", "now" — for a class later today. */
export function countdown(now: HM, start: HM): string {
  const mins = hmToMinutes(start) - hmToMinutes(now);
  if (mins <= 0) return 'now';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `in ${m} min`;
  return m ? `in ${h} h ${m} min` : `in ${h} h`;
}

/** "today", "tomorrow", "in 5 days". */
export function daysAway(today: ISODate, date: ISODate): string {
  const d = diffDays(date, today);
  if (d <= 0) return 'today';
  if (d === 1) return 'tomorrow';
  return `in ${d} days`;
}

/** Official notices that are deadlines rather than days off (payments, drops, exams, grade dates). */
const DEADLINE_KINDS = new Set(['ACADEMIC', 'PAYMENT', 'EXAM']);

/**
 * "Due soon": open assessments, open tasks with a due date and official deadlines from today through
 * `days` days ahead, by date then time. Items must already be built for that range.
 */
export function dueSoon(items: readonly AgendaItem[], today: ISODate, days = 14): AgendaItem[] {
  const last = addDays(today, days);
  return items
    .filter((it) => it.date >= today && it.date <= last)
    .filter((it) =>
      it.kind === 'assessment' || it.kind === 'task' ? !it.done : it.kind === 'official' && !!it.officialKind && DEADLINE_KINDS.has(it.officialKind),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? ''));
}

export interface AttendanceAlert {
  course: Course;
  stats: AttendanceStats;
}

/** Courses at or near their attendance minimum, worst first. */
export function attendanceAlerts(
  courses: readonly Course[],
  occurrences: readonly ClassOccurrence[],
  logs: ReadonlyMap<string, ClassLog>,
  today: ISODate,
): AttendanceAlert[] {
  const out: AttendanceAlert[] = [];
  for (const course of courses) {
    const stats = attendanceStats(
      occurrences.filter((o) => o.courseId === course.id),
      logs,
      today,
      course.attendanceMin,
    );
    if (stats.status === 'below' || stats.status === 'close') out.push({ course, stats });
  }
  return out.sort((a, b) => (a.stats.status === b.stats.status ? a.stats.absencesLeft - b.stats.absencesLeft : a.stats.status === 'below' ? -1 : 1));
}
