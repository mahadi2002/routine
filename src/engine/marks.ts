/**
 * Course marks with the student's own marking rules: best-of groups (CTs, assignments, presentations…), single exams
 * (mid-term, final) and attendance. Shows what's secured, the grade at the current pace, and what a target needs.
 * Pure: no UI or storage imports.
 */
import { GRADES, type Letter } from './grades';

export type PartKind = 'best' | 'exam' | 'attendance';

export interface Score {
  id: string;
  got: number;
  outOf: number;
}

export interface AttendanceRule {
  /** Marks in proportion to attendance, or by a table of bands from the course outline. */
  mode: 'proportional' | 'bands';
  /** Highest band first is not required; the best band the attendance reaches applies. */
  bands?: { minPercent: number; marksPercent: number }[];
  /** Use the attendance marked in রুটিন, or a percentage the student enters. */
  source: 'app' | 'manual';
  manualPercent?: number;
}

export interface MarkPart {
  id: string;
  label: string;
  /** Marks out of the course's 100. */
  weight: number;
  kind: PartKind;
  /** Marked after the term (the final exam). */
  final?: boolean;
  /** Best-of groups: how many of the scores count (all when absent). */
  countBest?: number;
  scores: Score[];
  attendance?: AttendanceRule;
}

export interface CourseMarks {
  parts: MarkPart[];
  /** The grade the student is aiming for. */
  target?: Letter;
}

export interface PartResult {
  id: string;
  /** Marks already earned for certain (missing scores count as zero). */
  secured: number;
  /** How much of the part's weight has been marked so far. */
  graded: number;
  /** Which scores count, for best-of groups. */
  counted: string[];
}

export interface MarksStanding {
  parts: PartResult[];
  total: number;
  secured: number;
  graded: number;
  /** Share of marked work earned, 0–1; undefined before anything is marked. */
  pace?: number;
  /** Total and grade if the rest goes at the same pace. */
  projected?: { marks: number; letter: Letter };
  /** Per grade: the average still needed across what's left (0–1), and whether it can be reached. */
  needed: { letter: Letter; floor: number; marks: number; average: number; reachable: boolean; secured: boolean }[];
}

/** Lowest total for each grade, from UIU's published bands ("86–89" → 86); F is everything below D. */
export const GRADE_FLOORS = GRADES.filter((g) => g.letter !== 'F').map((g) => ({ letter: g.letter as Letter, floor: Number.parseInt(g.marks, 10) }));

export function letterFor(marks: number): Letter {
  return GRADE_FLOORS.find((g) => marks >= g.floor)?.letter ?? 'F';
}

const pct = (s: Score) => (s.outOf > 0 ? Math.min(1, Math.max(0, s.got / s.outOf)) : 0);
const r1 = (n: number) => Math.round(n * 10) / 10;

export function attendanceMarksShare(rule: AttendanceRule, percent: number): number {
  if (rule.mode === 'proportional') return Math.min(1, Math.max(0, percent / 100));
  const band = [...(rule.bands ?? [])].sort((a, b) => b.minPercent - a.minPercent).find((b) => percent >= b.minPercent);
  return band ? Math.min(1, band.marksPercent / 100) : 0;
}

export function partResult(p: MarkPart, attendancePercent?: number): PartResult {
  if (p.kind === 'attendance') {
    const percent = p.attendance?.source === 'manual' ? p.attendance.manualPercent : attendancePercent;
    if (percent === undefined || !p.attendance) return { id: p.id, secured: 0, graded: 0, counted: [] };
    return { id: p.id, secured: attendanceMarksShare(p.attendance, percent) * p.weight, graded: p.weight, counted: [] };
  }
  if (p.kind === 'exam') {
    const s = p.scores[0];
    return s ? { id: p.id, secured: pct(s) * p.weight, graded: p.weight, counted: [s.id] } : { id: p.id, secured: 0, graded: 0, counted: [] };
  }
  const need = p.countBest && p.countBest > 0 ? p.countBest : p.scores.length;
  if (!need) return { id: p.id, secured: 0, graded: 0, counted: [] };
  const best = [...p.scores].sort((a, b) => pct(b) - pct(a)).slice(0, need);
  return {
    id: p.id,
    secured: (best.reduce((n, s) => n + pct(s), 0) / need) * p.weight,
    graded: (Math.min(best.length, need) / need) * p.weight,
    counted: best.map((s) => s.id),
  };
}

export function marksStanding(marks: CourseMarks, attendancePercent?: number): MarksStanding {
  const parts = marks.parts.map((p) => partResult(p, attendancePercent));
  const total = marks.parts.reduce((n, p) => n + p.weight, 0);
  const secured = parts.reduce((n, p) => n + p.secured, 0);
  const graded = parts.reduce((n, p) => n + p.graded, 0);
  const left = Math.max(0, total - graded);
  const pace = graded > 0 ? secured / graded : undefined;
  const projected = pace !== undefined ? { marks: r1(secured + pace * left), letter: letterFor(secured + pace * left) } : undefined;
  const needed = GRADE_FLOORS.map(({ letter, floor }) => {
    const marksNeeded = Math.max(0, floor - secured);
    return {
      letter,
      floor,
      marks: r1(marksNeeded),
      average: left > 0 ? marksNeeded / left : marksNeeded > 0 ? Infinity : 0,
      reachable: marksNeeded <= left + 1e-9,
      secured: marksNeeded === 0,
    };
  });
  return { parts, total, secured: r1(secured), graded: r1(graded), pace, projected, needed };
}

/** Reads what's stored on a course, including the first version (a fixed split plus entries per part). */
export function normalizeMarks(raw: unknown): CourseMarks | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const m = raw as { parts?: unknown; target?: Letter; components?: { id: string; label: string; weight: number; final?: boolean }[]; entries?: { componentId: string; got: number; outOf: number }[] };
  if (Array.isArray(m.parts)) return { parts: m.parts as MarkPart[], target: m.target };
  if (!Array.isArray(m.components)) return undefined;
  return {
    parts: m.components.map((c) => {
      const e = m.entries?.find((x) => x.componentId === c.id);
      return { id: c.id, label: c.label, weight: c.weight, kind: 'exam', ...(c.final ? { final: true } : {}), scores: e ? [{ id: `${c.id}-1`, got: e.got, outOf: e.outOf }] : [] };
    }),
  };
}
