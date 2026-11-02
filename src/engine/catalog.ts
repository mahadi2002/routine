/**
 * University structure: schools, programmes, each programme's curriculum batches and their course lists,
 * plus which academic calendar a programme follows. Pure: no UI or storage imports.
 */
import type { CourseKind } from './types';

export interface CatalogCourse {
  code: string;
  title: string;
  credits?: number;
  kind: CourseKind;
  /** The curriculum's requirement group, e.g. "(F) Core – Programming (13 credits)". */
  category?: string;
  /** As printed in the curriculum, e.g. "CSE 2215, CSE 2216". */
  prerequisites?: string;
}

/** A curriculum batch, e.g. "Spring 2023 onwards". A programme lists its current batch first. */
export interface CurriculumRef {
  id: string;
  name: string;
  /** Credits this batch's curriculum requires, where its own document states it. */
  degreeCredits?: number;
  minCgpa?: number;
  /** The curriculum document the figures come from. */
  source?: string;
}

export interface DegreeRequirement {
  credits?: number;
  minCgpa?: number;
  /** True when the figures are this batch's own; false when they're the programme's current ones. */
  forBatch: boolean;
  source?: string;
}

/** What a student's batch needs to graduate: its own curriculum's figures, else the programme's current ones. */
export function degreeRequirement(dept: Department | undefined, curriculumId: string | undefined): DegreeRequirement {
  const batch = dept?.curricula.find((c) => c.id === curriculumId);
  if (batch?.degreeCredits) return { credits: batch.degreeCredits, minCgpa: batch.minCgpa ?? dept?.minCgpa, forBatch: true, source: batch.source };
  // No batch chosen (or none known): the current curriculum's figures, said to be the programme's, not theirs.
  const current = dept?.curricula[0];
  if (current?.degreeCredits) return { credits: current.degreeCredits, minCgpa: current.minCgpa ?? dept?.minCgpa, forBatch: false, source: current.source };
  return { credits: dept?.degreeCredits, minCgpa: dept?.minCgpa, forBatch: false };
}

/** One programme's course lists (data/uiu/courses/<programme>.json), loaded only when needed. */
export interface ProgrammeCourses {
  programme: string;
  curricula: (CurriculumRef & { courses: CatalogCourse[]; plan?: TermPlan[] })[];
}

/** The courses the curriculum suggests for one trimester or semester (1 = first). */
export interface TermPlan {
  term: number;
  courses: { code?: string; title: string }[];
}

export interface Department {
  id: string;
  name: string;
  /** The degree's short name, e.g. "BSCSE", "MBA". */
  program?: string;
  level: 'undergraduate' | 'graduate';
  /**
   * The academic calendar series this programme follows ("undergraduate", "graduate" or "pharmacy"). UIU publishes one
   * calendar per programme group each trimester; "undergraduate" maps to `uiu-<code>`, any other series to
   * `uiu-<code>-<series>`.
   */
  calendar: string;
  /** Credits needed for the degree, from the programme's published rule (absent where none is published). */
  degreeCredits?: number;
  /** Minimum CGPA to graduate: 2.00 by UIU policy unless the programme states more. */
  minCgpa?: number;
  curricula: CurriculumRef[];
}

export interface School {
  id: string;
  name: string;
  departments: Department[];
}

export interface Catalog {
  institution: string;
  /** Where the data came from and when it was checked. */
  source: string;
  schools: School[];
}

export function allDepartments(c: Catalog): Department[] {
  return c.schools.flatMap((s) => s.departments);
}

export function findDepartment(c: Catalog, id: string): Department | undefined {
  return allDepartments(c).find((d) => d.id === id);
}

/** Trimester id of the calendar a department follows in a trimester, e.g. ("undergraduate", "263") → "uiu-263". */
export function calendarIdFor(dept: Pick<Department, 'calendar'>, trimesterCode: string): string {
  return dept.calendar === 'undergraduate' ? `uiu-${trimesterCode}` : `uiu-${trimesterCode}-${dept.calendar}`;
}

/** Course codes are compared without spaces or case ("cse3421" = "CSE 3421"). */
export function codeKey(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase();
}

/** The courses of a curriculum batch; the current batch when none is chosen or the choice no longer exists. */
export function curriculumCourses(file: ProgrammeCourses | undefined, curriculumId?: string): CatalogCourse[] {
  return withCourses(file, curriculumId)?.courses ?? [];
}

/** The chosen curriculum, or the current one when it's unknown or only its degree figures are on file (older batches). */
function withCourses(file: ProgrammeCourses | undefined, curriculumId?: string) {
  const chosen = file?.curricula.find((c) => c.id === curriculumId);
  return chosen?.courses.length ? chosen : (file?.curricula.find((c) => c.courses.length) ?? file?.curricula[0]);
}

/** The suggested courses for a term number, with their catalog details where the code is known. */
export function termPlan(file: ProgrammeCourses | undefined, curriculumId: string | undefined, term: number): (CatalogCourse | { code?: undefined; title: string })[] {
  const cu = withCourses(file, curriculumId);
  const plan = cu?.plan?.find((p) => p.term === term);
  if (!cu || !plan) return [];
  return plan.courses.map((c) => (c.code && findCatalogCourse(cu.courses, c.code)) || { title: c.title });
}

export function findCatalogCourse(courses: readonly CatalogCourse[], code: string): CatalogCourse | undefined {
  const k = codeKey(code);
  return courses.find((c) => codeKey(c.code) === k);
}
