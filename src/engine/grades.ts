/**
 * Letter grades, grade points and GPA for the end-of-term check-in and the CGPA tracker. Pure: no UI or
 * storage imports. The scale is UIU's grading policy (4.00 scale).
 */

export const GRADES = [
  { letter: 'A', points: 4.0, marks: '90–100' },
  { letter: 'A-', points: 3.67, marks: '86–89' },
  { letter: 'B+', points: 3.33, marks: '82–85' },
  { letter: 'B', points: 3.0, marks: '78–81' },
  { letter: 'B-', points: 2.67, marks: '74–77' },
  { letter: 'C+', points: 2.33, marks: '70–73' },
  { letter: 'C', points: 2.0, marks: '66–69' },
  { letter: 'C-', points: 1.67, marks: '62–65' },
  { letter: 'D+', points: 1.33, marks: '58–61' },
  { letter: 'D', points: 1.0, marks: '55–57' },
  { letter: 'F', points: 0, marks: 'below 55' },
] as const;

export type Letter = (typeof GRADES)[number]['letter'];

export function gradePoints(letter: Letter): number {
  return GRADES.find((g) => g.letter === letter)!.points;
}

export interface GradedCourse {
  credits: number;
  letter: Letter;
}

/** Credit-weighted grade point average, rounded to two places; undefined with no credits. */
export function gpa(courses: readonly GradedCourse[]): number | undefined {
  const credits = courses.reduce((n, c) => n + c.credits, 0);
  if (!credits) return undefined;
  const points = courses.reduce((n, c) => n + c.credits * gradePoints(c.letter), 0);
  return Math.round((points / credits) * 100) / 100;
}

/** Earned credits: every passed course (anything but F). */
export function earnedCredits(courses: readonly GradedCourse[]): number {
  return courses.filter((c) => c.letter !== 'F').reduce((n, c) => n + c.credits, 0);
}

/**
 * CGPA over every graded course so far. A course taken again counts only its latest grade, as UIU's
 * improvement policy replaces the earlier one. Pass the terms oldest first.
 */
export function cgpa(terms: readonly (readonly (GradedCourse & { code: string })[])[]): number | undefined {
  const latest = new Map<string, GradedCourse>();
  for (const term of terms) for (const c of term) latest.set(c.code.replace(/\s+/g, '').toUpperCase(), c);
  return gpa([...latest.values()]);
}

/** Share of the degree's credits earned, 0 to 1. */
export function degreeProgress(earned: number, required: number | undefined): number | undefined {
  return required ? Math.min(1, earned / required) : undefined;
}

/** Whether the term ended with nothing failed. */
export function passedAll(courses: readonly Pick<GradedCourse, 'letter'>[]): boolean {
  return courses.every((c) => c.letter !== 'F');
}
