import { formatDate, formatRange, inRange, timesOverlap } from './dates';
import { EXAM_TYPES, assessmentLabel, DEFAULT_EVENT_TYPES } from './eventTypes';
import { removalRules } from './schedule';
import type { Assessment, CalendarVersion, Course, EventTypeStyle, ISODate } from './types';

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
