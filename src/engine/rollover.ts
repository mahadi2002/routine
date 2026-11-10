/**
 * Moving a student to the next term once theirs is finished. Pure: no UI or storage imports.
 * Calendar ids look like 'uiu-263', 'uiu-263-graduate' or 'uiu-263-pharmacy' (UIU code: year and season).
 */
import { addDays } from './dates';
import { intakeName, shiftTrimester } from './profile';
import type { CalendarVersion, ISODate, Trimester } from './types';

const ID = /^uiu-(\d{3})(?:-([a-z]+))?$/;

/** The calendar id of the term after `id`. B.Pharm runs Spring and Fall semesters only, so it skips Summer. */
export function nextTermId(id: string): string | undefined {
  const m = ID.exec(id);
  if (!m) return undefined;
  const series = m[2];
  let code = shiftTrimester(m[1]!, 1);
  if (series === 'pharmacy' && code[2] === '2') code = shiftTrimester(code, 1);
  return series ? `uiu-${code}-${series}` : `uiu-${code}`;
}

/** The trimester record for a calendar id, named like the bundled ones: "Spring 2027", "Spring 2027 (graduate)". */
export function trimesterFor(id: string): Trimester | undefined {
  const m = ID.exec(id);
  if (!m) return undefined;
  const suffix = m[2] === 'graduate' ? ' (graduate)' : m[2] === 'pharmacy' ? ' (B.Pharm semester)' : '';
  return { id, institutionId: 'uiu', code: m[1]!, name: intakeName(m[1]!) + suffix };
}

/** The last exam day of a term (the final exam window's end), or its last class day without one. */
export function termOverOn(cal: Pick<CalendarVersion, 'rules' | 'classesEnd'>): ISODate {
  const final = (cal.rules as readonly { type: string; exam?: string; start: string; end?: string }[]).find((r) => r.type === 'EXAM_WINDOW' && r.exam === 'FINAL');
  return final ? (final.end ?? final.start) : cal.classesEnd;
}

/**
 * Whether to move on to the next term today. Only after this term is over and the next term's calendar is here; and
 * then once the student has told রুটিন how the term went, or a week before the next term's classes, whichever is first,
 * so the end-of-term check-in still shows in between.
 */
export function shouldMoveOn(current: Pick<CalendarVersion, 'rules' | 'classesEnd'>, next: Pick<CalendarVersion, 'classesStart'> | undefined, today: ISODate, checkedIn: boolean): boolean {
  if (!next || today <= termOverOn(current)) return false;
  return checkedIn || today >= addDays(next.classesStart, -7);
}
