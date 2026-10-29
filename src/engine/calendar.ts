import { isISODate, WEEK } from './dates';
import type { CalendarFile, CalendarVersion } from './types';

/** Checks a calendar data file. Returns a list of problems (empty when valid). */
export function validateCalendar(file: CalendarFile): string[] {
  return validateVersion(file.version);
}

/** Checks a calendar version's dates and rules. Returns a list of problems (empty when valid). */
export function validateVersion(v: Pick<CalendarVersion, 'classesStart' | 'classesEnd' | 'rules' | 'events'>): string[] {
  const errs: string[] = [];
  if (!isISODate(v.classesStart) || !isISODate(v.classesEnd)) errs.push('classesStart/classesEnd must be YYYY-MM-DD');
  if (v.classesStart > v.classesEnd) errs.push('classesStart is after classesEnd');
  const ids = new Set<string>();
  for (const r of v.rules) {
    if (ids.has(r.id)) errs.push(`duplicate rule id ${r.id}`);
    ids.add(r.id);
    if (r.type === 'MAKEUP_DAY') {
      if (!isISODate(r.date)) errs.push(`${r.id}: bad date`);
      if (!WEEK.includes(r.weekday)) errs.push(`${r.id}: bad weekday`);
    } else if (r.type === 'MOVE_COURSE') {
      if (!isISODate(r.from) || !isISODate(r.to)) errs.push(`${r.id}: bad date`);
    } else {
      if (!isISODate(r.start) || (r.end !== undefined && !isISODate(r.end))) errs.push(`${r.id}: bad date`);
      if (r.end && r.end < r.start) errs.push(`${r.id}: end before start`);
      if (r.type === 'EXAM_WINDOW' && !r.exam) errs.push(`${r.id}: exam window needs "exam"`);
    }
  }
  for (const e of v.events) {
    if (!isISODate(e.start) || (e.end !== undefined && !isISODate(e.end))) errs.push(`${e.id}: bad date`);
  }
  return errs;
}
