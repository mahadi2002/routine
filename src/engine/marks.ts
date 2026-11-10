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
  /** Groups where every score counts: how many there will be, so missing ones count as zero until marked. */
  expected?: number;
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
  /** Marks likely at the end if things carry on as now (attendance), kept out of "secured" because they can still fall. */
  estimate?: number;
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
/** Marks shown next to a grade: rounded down, so 89.97 reads 89.9 beside its A- rather than 90.0. */
const down1 = (n: number) => Math.floor(n * 10 + 1e-9) / 10;
/** Marks still needed: rounded up, so following the number always reaches the grade. */
const up1 = (n: number) => Math.ceil(n * 10 - 1e-9) / 10;

export function attendanceMarksShare(rule: AttendanceRule, percent: number): number {
  if (rule.mode === 'proportional') return Math.min(1, Math.max(0, percent / 100));
  const band = [...(rule.bands ?? [])].sort((a, b) => b.minPercent - a.minPercent).find((b) => percent >= b.minPercent);
  return band ? Math.min(1, band.marksPercent / 100) : 0;
}

export function partResult(p: MarkPart, attendancePercent?: number): PartResult {
  if (p.kind === 'attendance') {
    const percent = p.attendance?.source === 'manual' ? p.attendance.manualPercent : attendancePercent;
    if (percent === undefined || !p.attendance) return { id: p.id, secured: 0, graded: 0, counted: [] };
    return { id: p.id, secured: 0, graded: 0, estimate: attendanceMarksShare(p.attendance, percent) * p.weight, counted: [] };
  }
  if (p.kind === 'exam') {
    const s = p.scores[0];
    return s ? { id: p.id, secured: pct(s) * p.weight, graded: p.weight, counted: [s.id] } : { id: p.id, secured: 0, graded: 0, counted: [] };
  }
  // Best-of scores only ever add, so what's in is secured. When every score counts, the ones still to come count as zero.
  const need = p.countBest && p.countBest > 0 ? p.countBest : Math.max(p.expected ?? 0, p.scores.length);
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
  const estimate = parts.reduce((n, p) => n + (p.estimate ?? 0), 0);
  const estimatedWeight = marks.parts.reduce((n, p, i) => n + (parts[i]?.estimate !== undefined ? p.weight : 0), 0);
  const atPace = pace !== undefined ? secured + estimate + pace * Math.max(0, left - estimatedWeight) : undefined;
  const projected = atPace !== undefined ? { marks: down1(atPace), letter: letterFor(atPace) } : undefined;
  const needed = GRADE_FLOORS.map(({ letter, floor }) => {
    const marksNeeded = Math.max(0, floor - secured);
    return {
      letter,
      floor,
      marks: up1(marksNeeded),
      average: left > 0 ? marksNeeded / left : marksNeeded > 0 ? Infinity : 0,
      reachable: marksNeeded <= left + 1e-9,
      secured: marksNeeded === 0,
    };
  });
  return { parts, total, secured: down1(secured), graded: r1(graded), pace, projected, needed };
}

type LegacyComponent = { id: string; label: string; weight: number; final?: boolean };

/**
 * Reads what's stored on a course, including the first version: a split plus entries per part, where a missing split
 * meant the department's published one (`fallback`).
 */
export function normalizeMarks(raw: unknown, fallback?: readonly LegacyComponent[]): CourseMarks | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const m = raw as { parts?: unknown; target?: Letter; components?: LegacyComponent[]; entries?: { componentId: string; got: number; outOf: number }[] };
  if (Array.isArray(m.parts)) return { parts: m.parts as MarkPart[], ...(GRADE_FLOORS.some((g) => g.letter === m.target) ? { target: m.target } : {}) };
  const components = Array.isArray(m.components) ? m.components : Array.isArray(m.entries) && m.entries.length ? fallback : undefined;
  if (!components) return undefined;
  return {
    parts: components.map((c) => {
      const e = m.entries?.find((x) => x.componentId === c.id);
      return { id: c.id, label: c.label, weight: c.weight, kind: 'exam', ...(c.final ? { final: true } : {}), scores: e ? [{ id: `${c.id}-1`, got: e.got, outOf: e.outOf }] : [] };
    }),
  };
}
