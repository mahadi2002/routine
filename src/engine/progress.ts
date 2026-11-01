/**
 * CGPA and degree progress across terms, including what a student finished before using রুটিন.
 * Pure: no UI or storage imports.
 */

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
