/**
 * Official per-section data staff enter each term once UIU announces it: the exam routine (mid-terms and finals) and
 * the offered sections of the coming trimester. Staff paste rows copied from UIU's sheet; students get their own
 * exams added to their calendar and see which sections fit together. Pure: no UI or storage imports.
 */
import { codeKey } from './catalog';
import { classClashes } from './conflicts';
import { isISODate } from './dates';
import type { Assessment, Course, HM, ISODate, Weekday } from './types';

export type ExamKind = 'mid' | 'final';

export interface ExamRow {
  code: string;
  /** Empty: every section of the course sits the exam together. */
  section: string;
  date: ISODate;
  start: HM;
  end: HM;
  room?: string;
}

export interface ParseResult<T> {
  rows: T[];
  /** "Line 4: …" for each line that couldn't be read; nothing is saved while there are any. */
  errors: string[];
}

const split = (line: string) => line.split(/\t|\||;|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.trim().replace(/^"|"$/g, ''));
const CODE = /^([A-Za-z]{2,6})\s*(\d{3,4}[A-Za-z]?)$/;
const normCode = (s: string) => {
  const m = CODE.exec(s.trim());
  return m ? `${m[1]!.toUpperCase()} ${m[2]!.toUpperCase()}` : null;
};

/** "2026-12-06", "06/12/2026" or "6-12-2026" (day first, as in Bangladesh). Only days that exist (no 31/02). */
export function parseDate(s: string): ISODate | null {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s.trim());
  const iso = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : s.trim();
  return isISODate(iso) ? iso : null;
}

/** "09:00", "9:00", "9:00 AM", "2:30 pm" → "HH:MM". */
export function parseTime(s: string): HM | null {
  const m = /^(\d{1,2})[:.](\d{2})\s*([ap]\.?m\.?)?$/i.exec(s.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = m[3]?.[0]?.toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` as HM;
}

/** Rows like "CSE 3421, A, 2026-12-06, 9:00 AM, 11:00 AM, 330". Section "" or "All" means every section. */
export function parseExamRows(text: string): ParseResult<ExamRow> {
  const rows: ExamRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim() || /^\s*(code|course)\b/i.test(raw)) return;
    const [c = '', sec = '', d = '', s = '', e = '', room = ''] = split(raw);
    const code = normCode(c);
    const section = /^(all|\*|-)?$/i.test(sec) ? '' : sec.toUpperCase().slice(0, 10);
    const date = parseDate(d);
    const start = parseTime(s);
    const end = parseTime(e);
    // One exam per course and section: students would silently get only the first of two lines.
    const key = `${code} ${section}`;
    const problem = !code
      ? `“${c}” isn’t a course code`
      : seen.has(key)
        ? `${code}${section ? ` section ${section}` : ' (all sections)'} is listed twice`
        : !date
          ? `“${d}” isn’t a date (use 2026-12-06 or 06/12/2026)`
          : !start || !end
            ? 'the times need to look like 9:00 AM or 14:30'
            : end <= start
              ? 'the end time is before the start'
              : null;
    if (code) seen.add(key);
    if (problem) errors.push(`Line ${i + 1}: ${problem}.`);
    else rows.push({ code: code!, section, date: date!, start: start!, end: end!, room: room || undefined });
  });
  return { rows, errors };
}

export interface MyExam extends ExamRow {
  course: Course;
  exam: ExamKind;
}

/** This student's exams: rows for their courses and sections (a row without a section counts for every section). */
export function myExams(rows: readonly ExamRow[], exam: ExamKind, courses: readonly Course[]): MyExam[] {
  const out: MyExam[] = [];
  for (const c of courses) {
    const mine = rows.filter((r) => codeKey(r.code) === codeKey(c.code) && (!r.section || r.section === c.section.toUpperCase()));
    // A section's own row wins over an "all sections" row.
    const row = mine.find((r) => r.section) ?? mine[0];
    if (row) out.push({ ...row, course: c, exam });
  }
  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

/** The exams not yet in the student's own list (same course, kind and day), as new assessments. */
export function examsToAdd(exams: readonly MyExam[], existing: readonly Assessment[], newId: () => string, now: string): Assessment[] {
  return exams
    .filter((x) => !existing.some((a) => a.courseId === x.course.id && a.type === x.exam && a.date === x.date))
    .map((x) => ({
      id: newId(),
      courseId: x.course.id,
      type: x.exam,
      title: x.exam === 'mid' ? 'Mid-term exam' : 'Final exam',
      date: x.date,
      start: x.start,
      end: x.end,
      notes: x.room ? `Room ${x.room} (official exam routine)` : 'From the official exam routine',
      history: [],
      createdAt: now,
      updatedAt: now,
    }));
}

// ---------------------------------------------------------------------------
// Offered sections
// ---------------------------------------------------------------------------

export interface OfferedSection {
  code: string;
  section: string;
  title: string;
  kind: 'theory' | 'lab';
  teacher?: string;
  sessions: { days: Weekday[]; start: HM; end: HM; room?: string }[];
}

const DAY: Record<string, Weekday> = { sat: 'SAT', sun: 'SUN', mon: 'MON', tue: 'TUE', wed: 'WED', thu: 'THU', fri: 'FRI', s: 'SAT', st: 'SAT' };

/** "Sat Tue 08:30-09:50 @330" or "Sat+Tue 8:30 AM-9:50 AM 330"; several sessions joined with " & ". */
function parseSessions(s: string): OfferedSection['sessions'] | null {
  const out: OfferedSection['sessions'] = [];
  for (const part of s.split(/\s*&\s*/)) {
    const m = /^([A-Za-z+/\s]+?)\s+(\d{1,2}[:.]\d{2}\s*(?:[ap]\.?m\.?)?)\s*[-–]\s*(\d{1,2}[:.]\d{2}\s*(?:[ap]\.?m\.?)?)(?:\s+@?\s*(\S.*))?$/i.exec(part.trim());
    if (!m) return null;
    const days = m[1]!.split(/[\s+/]+/).filter(Boolean).map((d) => DAY[d.toLowerCase().slice(0, 3)]);
    const start = parseTime(m[2]!);
    const end = parseTime(m[3]!);
    if (!days.length || days.some((d) => !d) || !start || !end || end <= start) return null;
    out.push({ days: [...new Set(days as Weekday[])], start, end, room: m[4]?.trim() || undefined });
  }
  return out.length ? out : null;
}

/** Rows like "CSE 3421, A, Software Engineering, Sat Tue 08:30-09:50 @330, Dr. X". A "Lab"/"Laboratory" title is a lab. */
export function parseOfferedRows(text: string): ParseResult<OfferedSection> {
  const rows: OfferedSection[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim() || /^\s*(code|course)\b/i.test(raw)) return;
    const [c = '', sec = '', title = '', times = '', teacher = ''] = split(raw);
    const code = normCode(c);
    const sessions = parseSessions(times);
    const key = `${code}|${sec.toUpperCase()}`;
    const problem = !code
      ? `“${c}” isn’t a course code`
      : !/^[A-Za-z0-9]{1,10}$/.test(sec)
        ? 'the section needs to be like A or 01'
        : !title
          ? 'the course title is missing'
          : !sessions
            ? `“${times}” isn’t a class time (use Sat Tue 08:30-09:50 @330)`
            : seen.has(key)
              ? `${code} section ${sec.toUpperCase()} is listed twice`
              : null;
    if (problem) errors.push(`Line ${i + 1}: ${problem}.`);
    else {
      seen.add(key);
      rows.push({ code: code!, section: sec.toUpperCase(), title: title.slice(0, 200), kind: /\blab(oratory)?\b/i.test(title) ? 'lab' : 'theory', teacher: teacher.slice(0, 120) || undefined, sessions: sessions! });
    }
  });
  return { rows, errors };
}

/** Clash warnings for one chosen section per course, worded like the course form's. */
export function sectionClashes(chosen: readonly OfferedSection[]): string[] {
  const asCourses = chosen.map((o, i) => ({ id: `s${i}`, code: `${o.code} (${o.section})`, sessions: o.sessions.map((s, k) => ({ id: `${i}-${k}`, ...s })) }) as unknown as Course);
  return classClashes(asCourses).map((c) => c.message);
}
