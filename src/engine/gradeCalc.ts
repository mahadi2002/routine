/**
 * The CGPA/GPA calculator. Pure: no UI or storage imports. UIU counts only the latest grade of a retaken course,
 * so a retake swaps the old grade's points for the new one without adding credits.
 */
import { gradePoints, type Letter } from './grades';

export interface CalcRow {
  credits: number;
  letter: Letter;
  /** The earlier grade when this is a retake. */
  previous?: Letter;
}

export interface CalcResult {
  /** This term's GPA over every row, retakes included. */
  termGpa?: number;
  /** CGPA after this term, when the current CGPA and credits are known. */
  cgpa?: number;
  /** Credits counted in the CGPA after this term. */
  credits: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function calculate(rows: readonly CalcRow[], current?: { cgpa: number; credits: number }): CalcResult {
  const termCredits = rows.reduce((n, r) => n + r.credits, 0);
  const termPoints = rows.reduce((n, r) => n + r.credits * gradePoints(r.letter), 0);
  let points = current ? current.cgpa * current.credits : 0;
  let credits = current?.credits ?? 0;
  for (const r of rows) {
    if (r.previous && current) points += r.credits * (gradePoints(r.letter) - gradePoints(r.previous));
    else {
      points += r.credits * gradePoints(r.letter);
      credits += r.credits;
    }
  }
  return { termGpa: termCredits ? r2(termPoints / termCredits) : undefined, cgpa: credits ? r2(points / credits) : undefined, credits };
}

/**
 * The term GPA needed over `termCredits` new credits to reach `target`, or what's possible: `reachable` is false
 * when even straight A's (4.00) fall short.
 */
export function neededGpa(current: { cgpa: number; credits: number }, termCredits: number, target: number): { gpa: number; reachable: boolean } | undefined {
  if (termCredits <= 0) return undefined;
  const need = (target * (current.credits + termCredits) - current.cgpa * current.credits) / termCredits;
  // Round away the floating-point dust first: 3.61 can come out as 3.6100000000000003 and would round up to 3.62.
  const exact = Math.round(need * 1e6) / 1e6;
  return { gpa: Math.max(0, Math.ceil(exact * 100) / 100), reachable: exact <= 4 };
}
