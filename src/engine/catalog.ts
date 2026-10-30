/**
 * University structure: schools, departments and each department's course list, plus which academic
 * calendar a department follows. Pure: no UI or storage imports.
 */
import type { CourseKind } from './types';

export interface CatalogCourse {
  code: string;
  title: string;
  credits?: number;
  kind: CourseKind;
}

export interface Department {
  id: string;
  name: string;
  /** The degree's short name, e.g. "BSCSE", "MBA". */
  program?: string;
  level: 'undergraduate' | 'graduate';
  /**
   * The academic calendar series this programme follows ("undergraduate" or "graduate"). UIU publishes one
   * calendar per programme group each trimester; "undergraduate" maps to `uiu-<code>`, any other series to
   * `uiu-<code>-<series>`.
   */
  calendar: string;
  courses: CatalogCourse[];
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

export function findCatalogCourse(dept: Department | undefined, code: string): CatalogCourse | undefined {
  if (!dept) return undefined;
  const k = codeKey(code);
  return dept.courses.find((c) => codeKey(c.code) === k);
}
