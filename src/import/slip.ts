import { WEEK } from '../engine/dates';
import type { CourseKind, HM, Weekday } from '../engine/types';

/**
 * Reading a registration slip, step by step, without any DOM:
 * PDF text items → lines → privacy redaction → detected course rows.
 *
 * Tuned on the UIU "Final Advising Request Form" (one row per course: code, title, credits,
 * section, day, time, room; each extra meeting day on its own row without a code), and kept
 * generic enough for simpler tables. Everything it finds is shown in an editable preview
 * before anything is saved.
 */

/** One positioned piece of text from a PDF page (pdf.js text content, flattened). */
export interface TextItem {
  str: string;
  x: number;
  /** Baseline, measured from the bottom of the page (PDF coordinates). */
  y: number;
  w: number;
  h: number;
  page: number;
}

export interface Line {
  page: number;
  y: number;
  /** Text runs separated by wide gaps (likely table cells). */
  cells: string[];
  text: string;
}

/** Groups text items into reading-order lines and splits each line into cells at wide gaps. */
export function toLines(items: readonly TextItem[]): Line[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const lines: { page: number; y: number; h: number; items: TextItem[] }[] = [];
  for (const it of sorted) {
    const last = lines.at(-1);
    if (last && last.page === it.page && Math.abs(last.y - it.y) <= Math.max(2, Math.min(last.h, it.h) * 0.5)) last.items.push(it);
    else lines.push({ page: it.page, y: it.y, h: it.h || 10, items: [it] });
  }
  return lines.map((l) => {
    const its = l.items.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let cur = '';
    let end = -Infinity;
    for (const it of its) {
      const gap = it.x - end;
      const charW = it.w / Math.max(1, it.str.length) || 5;
      if (cur && gap > charW * 2.5) {
        cells.push(cur.trim());
        cur = '';
      } else if (cur && gap > charW * 0.25 && !cur.endsWith(' ')) cur += ' ';
      cur += it.str;
      end = it.x + it.w;
    }
    if (cur.trim()) cells.push(cur.trim());
    return { page: l.page, y: l.y, cells, text: cells.join(' ') };
  });
}

/**
 * Removes things that identify the student before any parsing: long digit runs
 * (student IDs, phone numbers, payment references) and email addresses.
 */
export function redact(text: string): string {
  return text.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/\d[\d\s-]{5,}\d/g, (m) => (m.replace(/\D/g, '').length >= 7 ? '[number]' : m));
}

const NAME_LABEL = /^(?:student\s+)?name\s*:?\s*/i;

export function redactLines(lines: readonly Line[]): Line[] {
  return lines.map((l) => {
    const cells = l.cells.map(redact).map((c, i, all) => {
      // "Name: Jane Doe" in one cell, or "Name:" followed by the name in the next cell.
      if (NAME_LABEL.test(c) && c.replace(NAME_LABEL, '').trim()) return c.replace(/^((?:student\s+)?name\s*:?\s*).*$/i, '$1[name]');
      if (i > 0 && /^(?:student\s+)?name\s*:?$/i.test(all[i - 1]!.trim())) return '[name]';
      return c;
    });
    return { ...l, cells, text: cells.join(' ') };
  });
}

export interface DetectedSession {
  days: Weekday[];
  start: HM;
  end: HM;
  room?: string;
}

export interface DetectedCourse {
  code: string;
  section: string;
  title: string;
  kind: CourseKind;
  /** The first meeting time (editable in the preview). */
  days: Weekday[];
  start?: HM;
  end?: HM;
  room?: string;
  /** Further meeting times that differ from the first (e.g. a lab on another day). */
  more: DetectedSession[];
  /** What the reader could not find; shown as "check this" in the preview. */
  missing: ('section' | 'title' | 'days' | 'time')[];
}

// Not "AM 330" (a time followed by a room).
const CODE = /\b(?!(?:AM|PM)\b)([A-Z]{2,5})\s?-?(\d{3,4}[A-Z]?)\b/;
// "08:30 AM", "08:30:AM" (UIU), "8.30am", "13:00".
const TIME = /(\d{1,2})[:.](\d{2})[:\s]*([AaPp]\.?[Mm]\.?)?\s*(?:-|–|to)\s*(\d{1,2})[:.](\d{2})[:\s]*([AaPp]\.?[Mm]\.?)?/;
const DAY_WORDS: [RegExp, Weekday][] = [
  [/\bsat(urday)?\b/i, 'SAT'],
  [/\bsun(day)?\b/i, 'SUN'],
  [/\bmon(day)?\b/i, 'MON'],
  [/\btue(s|sday)?\b/i, 'TUE'],
  [/\bwed(nesday)?\b/i, 'WED'],
  [/\bthu(rs|rsday)?\b/i, 'THU'],
  [/\bfri(day)?\b/i, 'FRI'],
];
const DAY_TOKEN = /^(sat|sun|mon|tue|wed|thu|fri)[a-z]*,?$/i;
const LAB = /\b(lab|laboratory|sessional|practical)\b/i;
const CREDITS = /^\d{1,2}\.\d{1,2}$/;
const SECTION = /^[A-Z]{1,2}\d?$/;
const MONEY = /^-?\d{1,3}(,\d{3})+$|^-?0$/;
const ROOM = /^[A-Za-z0-9][\w-]{0,9}$/;

function to24(h: number, m: number, ampm: string | undefined, other?: string): HM | undefined {
  if (m > 59 || h > 23) return undefined;
  const p = (ampm ?? other ?? '').toLowerCase().replace(/\./g, '');
  let hh = h;
  if (p === 'pm' && h < 12) hh += 12;
  if (p === 'am' && h === 12) hh = 0;
  // Without AM/PM, class times before 8 are afternoon (e.g. "1:51" is 13:51).
  if (!p && h < 8) hh += 12;
  return `${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseTimeRange(text: string): { start: HM; end: HM } | undefined {
  const m = TIME.exec(text);
  if (!m) return undefined;
  const start = to24(+m[1]!, +m[2]!, m[3], m[6]);
  const end = to24(+m[4]!, +m[5]!, m[6], m[3]);
  return start && end && start < end ? { start, end } : undefined;
}

export function parseDays(text: string): Weekday[] {
  const found = new Set(DAY_WORDS.filter(([re]) => re.test(text)).map(([, d]) => d));
  // Compact forms such as "ST" (Sat+Tue) are institution-specific; not guessed here.
  return WEEK.filter((d) => found.has(d));
}

interface RowParts {
  title: string;
  section: string;
  days: Weekday[];
  time?: { start: HM; end: HM };
  room?: string;
}

/** Splits the text after a course code (or a continuation row) into its parts, reading the columns in order. */
function parseRow(rest: string): RowParts {
  let section = '';
  const labelled = /\bsec(?:tion)?\.?\s*[:-]?\s*([A-Z]{1,2}\d?)\b/i.exec(rest);
  if (labelled) {
    section = labelled[1]!.toUpperCase();
    rest = rest.replace(labelled[0], ' ');
  }
  const tm = TIME.exec(rest);
  const time = tm ? parseTimeRange(tm[0]) : undefined;
  let tokens = (tm ? rest.slice(0, tm.index) : rest).split(/\s+/).filter(Boolean);
  const after = tm ? rest.slice(tm.index + tm[0].length).split(/\s+/).filter(Boolean) : [];
  const room = after[0] && ROOM.test(after[0]) && !MONEY.test(after[0]) ? after[0] : undefined;
  while (tokens.length && MONEY.test(tokens.at(-1)!)) tokens.pop(); // fee columns on rows without a time
  const days: Weekday[] = [];
  while (tokens.length && DAY_TOKEN.test(tokens.at(-1)!)) days.unshift(...parseDays(tokens.pop()!));
  const credit = tokens.findIndex((t) => CREDITS.test(t));
  if (credit >= 0) {
    // UIU order: title, credits, section.
    if (!section && tokens[credit + 1] && SECTION.test(tokens[credit + 1]!)) section = tokens[credit + 1]!;
    tokens = tokens.slice(0, credit);
  } else if (!section && tokens.length > 1 && SECTION.test(tokens[0]!)) section = tokens.shift()!;
  else if (!section && tokens.length > 1 && SECTION.test(tokens.at(-1)!)) section = tokens.pop()!;
  const title = tokens.filter((t) => !/\[(number|email|name)\]/.test(t)).join(' ').replace(/\s+([,.)])/g, '$1').trim();
  return { title: /[A-Za-z]{3,}/.test(title) ? title : '', section, days: WEEK.filter((d) => days.includes(d)), time, room };
}

const fmtCode = (prefix: string, num: string) => `${prefix} ${num}`;

interface Building {
  code: string;
  section: string;
  title: string;
  sessions: { days: Weekday[]; start?: HM; end?: HM; room?: string }[];
}

function addSession(b: Building, p: RowParts) {
  if (!p.days.length && !p.time) return;
  const same = b.sessions.find((s) => s.start === p.time?.start && s.end === p.time?.end && s.room === p.room);
  if (same) same.days = WEEK.filter((d) => same.days.includes(d) || p.days.includes(d));
  else b.sessions.push({ days: p.days, start: p.time?.start, end: p.time?.end, room: p.room });
}

/** Finds course rows in redacted lines. Rows for the same code+section, and continuation rows, are merged. */
export function detectCourses(lines: readonly Line[]): DetectedCourse[] {
  const out = new Map<string, Building>();
  let last: Building | undefined;
  for (const l of lines) {
    const m = CODE.exec(l.text);
    if (!m) {
      // A row with only a day and time belongs to the course above it (UIU lists each meeting day on its own row).
      const p = parseRow(l.text);
      if (last && p.time && p.days.length && !p.title) addSession(last, p);
      else if (!p.time) last = undefined;
      continue;
    }
    const p = parseRow(l.text.slice(m.index + m[0].length));
    const code = fmtCode(m[1]!, m[2]!);
    const key = `${code}|${p.section}`;
    const b = out.get(key) ?? { code, section: p.section, title: '', sessions: [] };
    if (!b.title) b.title = p.title;
    addSession(b, p);
    out.set(key, b);
    last = b;
  }
  return [...out.values()].map((b) => {
    const timed = b.sessions.filter((s): s is DetectedSession => !!s.start && !!s.end);
    const first = timed[0] ?? b.sessions[0];
    const c: DetectedCourse = {
      code: b.code,
      section: b.section,
      title: b.title,
      kind: LAB.test(b.title) ? 'lab' : 'theory',
      days: first?.days ?? [],
      start: first?.start,
      end: first?.end,
      room: first?.room,
      more: timed.filter((s) => s !== first),
      missing: [],
    };
    c.missing = [
      ...(c.section ? [] : (['section'] as const)),
      ...(c.title ? [] : (['title'] as const)),
      ...(c.days.length ? [] : (['days'] as const)),
      ...(c.start ? [] : (['time'] as const)),
    ];
    return c;
  });
}

/** Whole pipeline from pdf.js text items. Only redacted text is ever parsed. */
export function readSlip(items: readonly TextItem[]): DetectedCourse[] {
  return detectCourses(redactLines(toLines(items)));
}
