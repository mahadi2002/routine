import { detectConflicts, type Conflict } from './conflicts';
import { formatDate, formatRange, WEEKDAY_SHORT } from './dates';
import { generateSchedule } from './schedule';
import type { Assessment, CalendarRule, CalendarVersion, Course, ISODate, OfficialEvent } from './types';

/** One human-readable change between two calendar versions. */
export interface CalendarChange {
  kind: 'added' | 'removed' | 'changed';
  what: 'rule' | 'event' | 'period';
  id: string;
  text: string;
}

export interface ClassChange {
  courseId: string;
  added: ISODate[];
  removed: ISODate[];
}

export interface CalendarUpdate {
  from: number;
  to: number;
  changes: CalendarChange[];
  /** Per course: class dates that appeared or disappeared. */
  classes: ClassChange[];
  /** Conflicts that did not exist under the old version. */
  newConflicts: Conflict[];
}

const TYPE_LABEL: Record<CalendarRule['type'], string> = {
  HOLIDAY: 'Holiday',
  BREAK: 'Break',
  SUSPENSION: 'Classes suspended',
  EXAM_WINDOW: 'Exam window',
  MAKEUP_DAY: 'Makeup day',
  MOVE_COURSE: 'Class moved',
};

export function describeRule(r: CalendarRule): string {
  switch (r.type) {
    case 'MAKEUP_DAY':
      return `${TYPE_LABEL[r.type]}: ${formatDate(r.date, { weekday: true })} runs the ${WEEKDAY_SHORT[r.weekday]} schedule`;
    case 'MOVE_COURSE':
      return `${TYPE_LABEL[r.type]}: ${r.courseCode}${r.section ? ` (${r.section})` : ''} from ${formatDate(r.from)} to ${formatDate(r.to)}`;
    default:
      return `${TYPE_LABEL[r.type]}: ${r.title}, ${formatRange(r.start, r.end)}${r.tentative ? ' (tentative)' : ''}`;
  }
}

function describeEvent(e: OfficialEvent): string {
  return `${e.title}, ${formatRange(e.start, e.end)}`;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function diffById<T extends { id: string }>(a: readonly T[], b: readonly T[], what: CalendarChange['what'], describe: (x: T) => string): CalendarChange[] {
  const before = new Map(a.map((x) => [x.id, x]));
  const after = new Map(b.map((x) => [x.id, x]));
  const out: CalendarChange[] = [];
  for (const [id, x] of after) {
    const old = before.get(id);
    if (!old) out.push({ kind: 'added', what, id, text: describe(x) });
    else if (!same(old, x)) out.push({ kind: 'changed', what, id, text: `${describe(old)} → ${describe(x)}` });
  }
  for (const [id, x] of before) if (!after.has(id)) out.push({ kind: 'removed', what, id, text: describe(x) });
  return out;
}

/** Rule, event and class-period differences between two versions. */
export function diffCalendars(a: CalendarVersion, b: CalendarVersion): CalendarChange[] {
  const out: CalendarChange[] = [];
  if (a.classesStart !== b.classesStart || a.classesEnd !== b.classesEnd) {
    out.push({
      kind: 'changed',
      what: 'period',
      id: 'period',
      text: `Classes: ${formatRange(a.classesStart, a.classesEnd)} → ${formatRange(b.classesStart, b.classesEnd)}`,
    });
  }
  out.push(...diffById(a.rules, b.rules, 'rule', describeRule));
  out.push(...diffById(a.events, b.events, 'event', describeEvent));
  return out;
}

/** What a revision means for one student: rule changes, their classes, and new clashes with their assessments. */
export function calendarUpdate(a: CalendarVersion, b: CalendarVersion, courses: readonly Course[], assessments: readonly Assessment[]): CalendarUpdate {
  const before = generateSchedule(courses, a).occurrences;
  const after = generateSchedule(courses, b).occurrences;
  const classes: ClassChange[] = [];
  for (const c of courses) {
    const x = new Set(before.filter((o) => o.courseId === c.id).map((o) => o.date));
    const y = new Set(after.filter((o) => o.courseId === c.id).map((o) => o.date));
    const added = [...y].filter((d) => !x.has(d)).sort();
    const removed = [...x].filter((d) => !y.has(d)).sort();
    if (added.length || removed.length) classes.push({ courseId: c.id, added, removed });
  }
  const oldIds = new Set(detectConflicts(a, courses, assessments).map((c) => c.id));
  return {
    from: a.version,
    to: b.version,
    changes: diffCalendars(a, b),
    classes,
    newConflicts: detectConflicts(b, courses, assessments).filter((c) => !oldIds.has(c.id)),
  };
}

/** Rough per-weekday class counts for a preview (one session per weekday). */
export function weekdayClassCounts(cal: CalendarVersion): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'] as const) {
    const course: Course = {
      id: d,
      trimesterId: cal.trimesterId,
      code: d,
      title: d,
      section: '',
      teacher: '',
      kind: 'theory',
      color: '#000000',
      attendanceMin: 0,
      sessions: [{ id: d, days: [d], start: '08:00', end: '09:00' }],
      exceptions: [],
      createdAt: '',
      updatedAt: '',
    };
    out[d] = generateSchedule([course], cal).occurrences.length;
  }
  return out;
}
