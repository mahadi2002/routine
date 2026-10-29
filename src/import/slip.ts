import { WEEK } from '../engine/dates';
import type { CourseKind, HM, Weekday } from '../engine/types';

/**
 * Reading a registration slip, step by step, without any DOM:
 * PDF text items → lines → privacy redaction → detected course rows.
 *
 * The detection is deliberately generic (course codes, sections, weekdays, time ranges)
 * because no real UIU slip has been seen yet. Everything it finds is shown in an editable
 * preview before anything is saved. A slip-specific parser can be added once a redacted
 * sample is available (PLAN.md Phase 4).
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

export function redactLines(lines: readonly Line[]): Line[] {
  return lines.map((l) => {
    const cells = l.cells.map(redact);
    return { ...l, cells, text: cells.join(' ') };
  });
}

export interface DetectedCourse {
  code: string;
  section: string;
  title: string;
  kind: CourseKind;
  days: Weekday[];
  start?: HM;
  end?: HM;
  room?: string;
  /** What the reader could not find; shown as "check this" in the preview. */
  missing: ('section' | 'title' | 'days' | 'time')[];
}

const CODE = /\b([A-Z]{2,5})\s?-?(\d{3,4}[A-Z]?)\b/;
const TIME = /(\d{1,2})[:.](\d{2})\s*([AaPp]\.?[Mm]\.?)?\s*(?:-|–|to)\s*(\d{1,2})[:.](\d{2})\s*([AaPp]\.?[Mm]\.?)?/;
const DAY_WORDS: [RegExp, Weekday][] = [
  [/\bsat(urday)?\b/i, 'SAT'],
  [/\bsun(day)?\b/i, 'SUN'],
  [/\bmon(day)?\b/i, 'MON'],
  [/\btue(s|sday)?\b/i, 'TUE'],
  [/\bwed(nesday)?\b/i, 'WED'],
  [/\bthu(rs|rsday)?\b/i, 'THU'],
  [/\bfri(day)?\b/i, 'FRI'],
];
const LAB = /\b(lab|laboratory|sessional|practical)\b/i;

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

function sectionFrom(cells: readonly string[], codeCell: number): string | undefined {
  for (const c of cells) {
    const m = /\bsec(?:tion)?\.?\s*[:-]?\s*([A-Z]{1,2}\d?)\b/i.exec(c);
    if (m) return m[1]!.toUpperCase();
  }
  // A short cell right after the code ("A", "B2") is very likely the section.
  const next = cells[codeCell + 1];
  if (next && /^[A-Z]{1,2}\d?$/.test(next.trim())) return next.trim();
  return undefined;
}

function titleFrom(cells: readonly string[], code: string): string | undefined {
  const candidates = cells
    .map((c) => c.replace(code, '').replace(CODE, '').trim())
    .filter((c) => /[A-Za-z]{3,}/.test(c) && !TIME.test(c) && parseDays(c).length === 0 && !/^sec(tion)?\b/i.test(c) && !/\[(number|email)\]/.test(c));
  return candidates.sort((a, b) => b.length - a.length)[0];
}

const fmtCode = (prefix: string, num: string) => `${prefix} ${num}`;

/** Finds course rows in redacted lines. Rows for the same code+section are merged. */
export function detectCourses(lines: readonly Line[]): DetectedCourse[] {
  const out = new Map<string, DetectedCourse>();
  for (const l of lines) {
    const ci = l.cells.findIndex((c) => CODE.test(c));
    if (ci < 0) continue;
    const m = CODE.exec(l.cells[ci]!)!;
    const code = fmtCode(m[1]!, m[2]!);
    const section = sectionFrom(l.cells, ci) ?? '';
    const key = `${code}|${section}`;
    const title = titleFrom(l.cells, m[0]);
    const time = parseTimeRange(l.text);
    const days = parseDays(l.cells.filter((c) => !/[A-Za-z]{4,}/.test(c.replace(/\b(sat|sun|mon|tue|wed|thu|fri)\w*/gi, ''))).join(' '));
    const prev = out.get(key);
    const merged: DetectedCourse = {
      code,
      section,
      title: prev?.title || title || '',
      kind: LAB.test(`${prev?.title ?? ''} ${title ?? ''}`) ? 'lab' : 'theory',
      days: WEEK.filter((d) => (prev?.days ?? []).includes(d) || days.includes(d)),
      start: prev?.start ?? time?.start,
      end: prev?.end ?? time?.end,
      missing: [],
    };
    out.set(key, merged);
  }
  return [...out.values()].map((c) => ({
    ...c,
    missing: [
      ...(c.section ? [] : (['section'] as const)),
      ...(c.title ? [] : (['title'] as const)),
      ...(c.days.length ? [] : (['days'] as const)),
      ...(c.start ? [] : (['time'] as const)),
    ],
  }));
}

/** Whole pipeline from pdf.js text items. Only redacted text is ever parsed. */
export function readSlip(items: readonly TextItem[]): DetectedCourse[] {
  return detectCourses(redactLines(toLines(items)));
}
