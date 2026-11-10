import { RRule, type Weekday as RRuleWeekday } from 'rrule';
import { fromUTC, inRange, maxDate, minDate, toUTC, weekdayOf } from './dates';
import type {
  CalendarVersion,
  ClassOccurrence,
  Course,
  HM,
  ISODate,
  MakeupRule,
  MoveCourseRule,
  RemovalRule,
  RemovedClass,
  Session,
  Weekday,
} from './types';

const RRULE_DAY: Record<Weekday, RRuleWeekday> = {
  SAT: RRule.SA,
  SUN: RRule.SU,
  MON: RRule.MO,
  TUE: RRule.TU,
  WED: RRule.WE,
  THU: RRule.TH,
  FRI: RRule.FR,
};

/** Weekly RRULE for a set of weekdays between two dates (date-only, floating at UTC midnight). */
export function weeklyRule(days: readonly Weekday[], from: ISODate, until: ISODate): RRule {
  return new RRule({
    freq: RRule.WEEKLY,
    byweekday: days.map((d) => RRULE_DAY[d]),
    dtstart: toUTC(from),
    until: toUTC(until),
    wkst: RRule.SA,
  });
}

export function expandWeekly(days: readonly Weekday[], from: ISODate, until: ISODate): ISODate[] {
  if (days.length === 0 || from > until) return [];
  return weeklyRule(days, from, until).all().map(fromUTC);
}

/** The dates a session is active for, clipped to the trimester's class period. */
export function sessionBounds(session: Session, cal: CalendarVersion): [ISODate, ISODate] {
  return [
    maxDate(session.from ?? cal.classesStart, cal.classesStart),
    minDate(session.until ?? cal.classesEnd, cal.classesEnd),
  ];
}

export function removalRules(cal: CalendarVersion): RemovalRule[] {
  return cal.rules.filter((r): r is RemovalRule => r.type !== 'MAKEUP_DAY' && r.type !== 'MOVE_COURSE');
}

export function makeupRules(cal: CalendarVersion): MakeupRule[] {
  return cal.rules.filter((r): r is MakeupRule => r.type === 'MAKEUP_DAY');
}

export function moveRules(cal: CalendarVersion): MoveCourseRule[] {
  return cal.rules.filter((r): r is MoveCourseRule => r.type === 'MOVE_COURSE');
}

/** The removal rule (holiday, break, suspension, exam window) covering a date, if any. */
export function removalOn(cal: CalendarVersion, date: ISODate): RemovalRule | undefined {
  return removalRules(cal).find((r) => inRange(date, r.start, r.end));
}

export function normalizeCode(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase();
}

function moveMatches(rule: MoveCourseRule, course: Course): boolean {
  if (normalizeCode(rule.courseCode) !== normalizeCode(course.code)) return false;
  return !rule.section || rule.section.trim().toUpperCase() === course.section.trim().toUpperCase();
}

type Draft = Omit<ClassOccurrence, 'key' | 'classNo' | 'trackNo'>;

export interface CourseSchedule {
  occurrences: ClassOccurrence[];
  removed: RemovedClass[];
}

/**
 * Builds every class of one course.
 * Order (PLAN.md): weekly RRULE → official removals (EXDATE) → makeup days (RDATE; the date's own
 * weekday classes are replaced by the copied schedule)
 * → MOVE_COURSE → the student's personal changes.
 */
export function generateCourse(course: Course, cal: CalendarVersion): CourseSchedule {
  const removals = removalRules(cal);
  const makeups = makeupRules(cal);
  const removed: RemovedClass[] = [];
  let drafts: Draft[] = [];

  for (const session of course.sessions) {
    const [from, until] = sessionBounds(session, cal);
    const seen = new Set<ISODate>();

    // 1. Weekly repeat, minus official removals.
    for (const date of expandWeekly(session.days, from, until)) {
      // A makeup day runs another weekday's schedule instead of its own.
      const rule = removals.find((r) => inRange(date, r.start, r.end)) ?? makeups.find((m) => m.date === date && m.weekday !== weekdayOf(date));
      if (rule) {
        removed.push({ courseId: course.id, sessionId: session.id, date, reason: 'official', ruleId: rule.id, title: rule.title ?? 'Makeup day' });
        continue;
      }
      seen.add(date);
      drafts.push(base(course, session, date, weekdayOf(date)));
    }

    // 2. Makeup days copy a weekday's whole schedule to another date.
    for (const rule of makeups) {
      if (!session.days.includes(rule.weekday) || !inRange(rule.date, from, until) || seen.has(rule.date)) continue;
      seen.add(rule.date);
      drafts.push({ ...base(course, session, rule.date, rule.weekday), isMakeup: true, makeupFor: rule.weekday });
    }
  }

  // 3. Official single-course moves.
  for (const rule of moveRules(cal)) {
    if (!moveMatches(rule, course)) continue;
    const d = drafts.find((x) => x.date === rule.from);
    if (!d) continue;
    d.date = rule.to;
    d.baseDate = rule.to;
    d.movedFrom = rule.from;
    d.movedBy = 'official';
    if (rule.start) d.start = rule.start;
    if (rule.end) d.end = rule.end;
    if (rule.room) d.room = rule.room;
  }

  // 4. Personal changes.
  for (const ex of course.exceptions) {
    if (ex.kind === 'extra') {
      drafts.push({
        courseId: course.id,
        extraId: ex.id,
        date: ex.date,
        baseDate: ex.date,
        start: ex.start,
        end: ex.end,
        room: ex.room,
        track: weekdayOf(ex.date),
        isMakeup: false,
        isExtra: true,
      });
      continue;
    }
    let d = drafts.find((x) => x.sessionId === ex.sessionId && x.baseDate === ex.date);
    if (!d && ex.kind === 'move') {
      // The student moved this class, and a later calendar made its original date a holiday: the move still stands
      // (as a move onto a date that became a holiday does), so the class isn't silently lost.
      const gone = removed.findIndex((r) => r.reason === 'official' && r.sessionId === ex.sessionId && r.date === ex.date);
      const session = course.sessions.find((s) => s.id === ex.sessionId);
      if (gone >= 0 && session) {
        removed.splice(gone, 1);
        d = base(course, session, ex.date, weekdayOf(ex.date));
        drafts.push(d);
      }
    }
    if (!d) continue;
    if (ex.kind === 'cancel') {
      drafts = drafts.filter((x) => x !== d);
      removed.push({ courseId: course.id, sessionId: ex.sessionId, date: ex.date, reason: 'personal', title: 'Cancelled' });
    } else {
      if (ex.toDate !== d.date) d.movedFrom = d.date;
      d.date = ex.toDate;
      d.movedBy = 'personal';
      if (ex.start) d.start = ex.start;
      if (ex.end) d.end = ex.end;
      if (ex.room !== undefined) d.room = ex.room;
    }
  }

  drafts.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const perTrack = new Map<Weekday, number>();
  const used = new Map<string, number>();
  const occurrences = drafts.map((d, i): ClassOccurrence => {
    const trackNo = (perTrack.get(d.track) ?? 0) + 1;
    perTrack.set(d.track, trackNo);
    // A second class of the course that day (a make-up or extra class beside the regular one) gets its own key, so
    // each keeps its own attendance. The first keeps the plain key every saved mark already uses.
    const plain = classKey(course.id, d.date);
    const n = (used.get(plain) ?? 0) + 1;
    used.set(plain, n);
    return { ...d, key: n === 1 ? plain : `${plain}|${n}`, classNo: i + 1, trackNo };
  });
  return { occurrences, removed };
}

function base(course: Course, session: Session, date: ISODate, track: Weekday): Draft {
  return {
    courseId: course.id,
    sessionId: session.id,
    date,
    baseDate: date,
    start: session.start,
    end: session.end,
    room: session.room,
    track,
    isMakeup: false,
  };
}

export function classKey(courseId: string, date: ISODate): string {
  return `${courseId}|${date}`;
}

/** All classes of all courses, sorted by date and time. */
export function generateSchedule(courses: readonly Course[], cal: CalendarVersion): CourseSchedule {
  const occurrences: ClassOccurrence[] = [];
  const removed: RemovedClass[] = [];
  for (const c of courses) {
    const s = generateCourse(c, cal);
    occurrences.push(...s.occurrences);
    removed.push(...s.removed);
  }
  occurrences.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return { occurrences, removed };
}

/** Next class of a course on or after `date`. */
export function nextClass(occurrences: readonly ClassOccurrence[], courseId: string, date: ISODate): ClassOccurrence | undefined {
  return occurrences.find((o) => o.courseId === courseId && o.date >= date);
}

/** The course's class time on a date (the first one if it meets twice), or undefined when it has no class that day. */
export function classTimeOn(occurrences: readonly ClassOccurrence[], courseId: string, date: ISODate): { start: HM; end: HM } | undefined {
  const o = occurrences.find((x) => x.courseId === courseId && x.date === date);
  return o && { start: o.start, end: o.end };
}

/** Last date the official calendar covers (end of finals or the last notice). */
export function calendarEnd(cal: CalendarVersion): ISODate {
  let end = cal.classesEnd;
  for (const r of removalRules(cal)) end = maxDate(end, r.end ?? r.start);
  for (const r of makeupRules(cal)) end = maxDate(end, r.date);
  for (const e of cal.events) end = maxDate(end, e.end ?? e.start);
  return end;
}
