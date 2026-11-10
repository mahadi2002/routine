/**
 * CGPA and degree progress across terms, including what a student finished before using রুটিন.
 * Pure: no UI or storage imports.
 */
import { passed, type CourseRecord, type RecordEntry } from './degree';
import { gpa, type Letter } from './grades';

/** What the student says they had before their first term in রুটিন (from their result sheet). */
export interface PriorRecord {
  credits: number;
  cgpa: number;
}

export interface TermResult {
  /** Credits graded this term (for the GPA). */
  credits: number;
  gpa: number;
  /** Credits passed this term (anything but F). */
  earned: number;
}

export interface Standing {
  /** Overall CGPA, rounded to two places; undefined with nothing graded. */
  cgpa?: number;
  /** Credits earned towards the degree. */
  earned: number;
  /** 0–1 of the degree, when the programme's total is known. */
  progress?: number;
  /** Credits still to go, when the programme's total is known. */
  remaining?: number;
}

/** Combines the prior record with each term's results into one standing. */
export function standing(prior: PriorRecord | undefined, terms: readonly TermResult[], degreeCredits?: number): Standing {
  const base = prior && prior.credits > 0 ? [{ credits: prior.credits, gpa: prior.cgpa, earned: prior.credits }] : [];
  const all = [...base, ...terms];
  const graded = all.reduce((n, t) => n + t.credits, 0);
  const points = all.reduce((n, t) => n + t.credits * t.gpa, 0);
  const earned = all.reduce((n, t) => n + t.earned, 0);
  return {
    cgpa: graded ? Math.round((points / graded) * 100) / 100 : undefined,
    earned,
    progress: degreeCredits ? Math.min(1, earned / degreeCredits) : undefined,
    remaining: degreeCredits ? Math.max(0, Math.round((degreeCredits - earned) * 10) / 10) : undefined,
  };
}

/** Checks the prior record the student types in. */
export function priorError(p: Partial<PriorRecord>): string | null {
  if (p.credits === undefined || Number.isNaN(p.credits) || p.credits < 0 || p.credits > 250) return 'Enter the credits you have completed (0 to 250).';
  if (p.credits > 0 && (p.cgpa === undefined || Number.isNaN(p.cgpa) || p.cgpa < 0 || p.cgpa > 4)) return 'Enter your CGPA, from 0.00 to 4.00.';
  return null;
}

/** A term result from courses: graded credits and their GPA, and every passed course's credits. */
function resultOf(entries: readonly RecordEntry[]): TermResult {
  const graded = entries.filter((e): e is RecordEntry & { letter: Letter } => !!e.letter && !!e.credits).map((e) => ({ credits: e.credits!, letter: e.letter }));
  return { credits: graded.reduce((n, c) => n + c.credits, 0), gpa: gpa(graded) ?? 0, earned: entries.filter(passed).reduce((n, e) => n + (e.credits ?? 0), 0) };
}

/**
 * Standing from the merged course record, so a retaken course counts once (its latest attempt). Courses from before
 * রুটিন come from the prior record when the student entered one, otherwise from the courses marked on the degree page,
 * never both: they describe the same courses.
 */
export function recordStanding(prior: PriorRecord | undefined, record: CourseRecord, degreeCredits?: number): Standing & { graded: number } {
  const entries = Object.values(record);
  const usePrior = !!prior && prior.credits > 0;
  const before = usePrior ? [] : [resultOf(entries.filter((e) => e.manual))];
  const since = resultOf(entries.filter((e) => !e.manual));
  const terms = [...before, since].filter((t) => t.credits || t.earned);
  return { ...standing(usePrior ? prior : undefined, terms, degreeCredits), graded: (usePrior ? prior.credits : 0) + terms.reduce((n, t) => n + t.credits, 0) };
}
