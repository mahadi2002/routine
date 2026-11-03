import { formatDate, formatRange, formatTime, inRange, timesOverlap, WEEKDAY_SHORT } from './dates';
import { EXAM_TYPES, assessmentLabel, DEFAULT_EVENT_TYPES } from './eventTypes';
import { removalRules } from './schedule';
import type { Assessment, CalendarVersion, Course, EventTypeStyle, ISODate } from './types';

export interface ClassClash {
  id: string;
  courseIds: [string, string];
  message: string;
}

/**
 * Two courses that meet on the same weekday at overlapping times, from their weekly class times. One warning per
 * pair of courses, naming the first day it happens. Courses without a fixed slot (FYDP, thesis) never clash.
 */
export function classClashes(courses: readonly Course[]): ClassClash[] {
  const out: ClassClash[] = [];
  const timed = courses.filter((c) => !c.noFixedSlot && c.sessions.length);
  for (let i = 0; i < timed.length; i++)
    for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i]!;
      const b = timed[j]!;
      const hit = a.sessions.flatMap((s) =>
        b.sessions.flatMap((t) => (timesOverlap(s.start, s.end, t.start, t.end) ? s.days.filter((d) => t.days.includes(d)).map((d) => ({ d, s, t })) : [])),
      )[0];
      if (!hit) continue;
      out.push({
        id: `clash:${a.id}:${b.id}`,
        courseIds: [a.id, b.id],
        message: `${a.code} (${formatTime(hit.s.start)}–${formatTime(hit.s.end)}) and ${b.code} (${formatTime(hit.t.start)}–${formatTime(hit.t.end)}) are both on ${WEEKDAY_SHORT[hit.d]} at the same time.`,
      });
    }
  return out;
}

export interface Conflict {
  id: string;
  kind: 'holiday' | 'exam-window' | 'exam-overlap';
  date: ISODate;
  message: string;
  assessmentIds: string[];
}

function describe(a: Assessment, course: Course | undefined, styles: readonly EventTypeStyle[]): string {
  const label = assessmentLabel(a.type, course?.kind ?? 'theory', styles);
  return `${label} for ${course?.code ?? 'a removed course'}`;
}

/** Conflict warnings from PLAN.md: holiday clashes, exams outside their window, overlapping exams. */
export function detectConflicts(
  cal: CalendarVersion,
  courses: readonly Course[],
  assessments: readonly Assessment[],
  styles: readonly EventTypeStyle[] = DEFAULT_EVENT_TYPES,
): Conflict[] {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const out: Conflict[] = [];
  const removals = removalRules(cal).filter((r) => r.type !== 'EXAM_WINDOW');
  const windows = removalRules(cal).filter((r) => r.type === 'EXAM_WINDOW');
  const open = assessments.filter((a) => !a.done);

  for (const a of open) {
    const course = byId.get(a.courseId);
    const hit = removals.find((r) => inRange(a.date, r.start, r.end));
    if (hit) {
      const what = hit.type === 'HOLIDAY' ? `a holiday (${hit.title})` : `a day when classes are off (${hit.title})`;
      out.push({
        id: `holiday:${a.id}`,
        kind: 'holiday',
        date: a.date,
        message: `Your ${describe(a, course, styles)} is now on ${what}.`,
        assessmentIds: [a.id],
      });
    }
    // Lab finals are usually held in class weeks, so only theory mids/finals are checked.
    if ((a.type === 'mid' || a.type === 'final') && course?.kind !== 'lab') {
      const want = a.type === 'mid' ? 'MID' : 'FINAL';
      const win = windows.find((w) => w.exam === want);
      if (win && !inRange(a.date, win.start, win.end)) {
        out.push({
          id: `window:${a.id}`,
          kind: 'exam-window',
          date: a.date,
          message: `Your ${describe(a, course, styles)} on ${formatDate(a.date)} is outside the ${win.title.toLowerCase()} window (${formatRange(win.start, win.end)}).`,
          assessmentIds: [a.id],
        });
      }
    }
  }

  const exams = open.filter((a) => EXAM_TYPES.has(a.type)).sort((x, y) => x.date.localeCompare(y.date));
  for (let i = 0; i < exams.length; i++) {
    for (let j = i + 1; j < exams.length && exams[j]!.date === exams[i]!.date; j++) {
      const a = exams[i]!;
      const b = exams[j]!;
      const timed = a.start && a.end && b.start && b.end;
      if (timed && !timesOverlap(a.start!, a.end!, b.start!, b.end!)) continue;
      out.push({
        id: `overlap:${a.id}:${b.id}`,
        kind: 'exam-overlap',
        date: a.date,
        message: `Your ${describe(a, byId.get(a.courseId), styles)} and ${describe(b, byId.get(b.courseId), styles)} ${timed ? 'overlap' : 'are on the same day'} (${formatDate(a.date, { weekday: true })}).`,
        assessmentIds: [a.id, b.id],
      });
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}
