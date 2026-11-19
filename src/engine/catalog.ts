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
  /** Not offered as a new choice (no course list, or not an intake batch); a student already on it keeps it. */
  hidden?: boolean;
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

const SEASON_INDEX: Record<string, number> = { Spring: 0, Summer: 1, Fall: 2 };
const codeIndex = (c: string) => Number(c.slice(0, 2)) * 3 + Number(c[2]) - 1;

/**
 * The intakes a curriculum batch covers, from its name, as trimester indexes (year × 3 + season): "Spring 2023
 * onwards", "Spring 2021-Fall 2022", "Batch 211–223 (amended 231)", "up to Summer 2018". Undefined when the name
 * has no dates ("Current curriculum").
 */
export function batchRange(name: string, now: string): [number, number] | undefined {
  const season = (s: string) => {
    const m = /(Spring|Summer|Fall)\s*20(\d\d)/.exec(s);
    return m ? Number(m[2]) * 3 + SEASON_INDEX[m[1]!]! : undefined;
  };
  const nowI = codeIndex(now);
  let m = /batch\s*(\d\d[123])\s*[–-]\s*(\d\d[123])/i.exec(name);
  if (m) return [codeIndex(m[1]!), codeIndex(m[2]!)];
  if (/onward|current/i.test(name)) {
    const from = season(name) ?? ((m = /batch\s*(\d\d[123])/i.exec(name)) ? codeIndex(m[1]!) : undefined);
    if (from === undefined) return undefined;
    // "Batch 183 onward (Fall 2018, amended 211)": the amendment starts the next batch.
    const amended = /batch\s*\d{3}\s*onward.*amended\s*(\d\d[123])/i.exec(name);
    return [from, amended ? codeIndex(amended[1]!) - 1 : nowI];
  }
  if ((m = /batch\s*(\d\d[123])/i.exec(name))) return [codeIndex(m[1]!), nowI];
  if (/up to/i.test(name)) {
    const to = season(name);
    return to === undefined ? undefined : [0, to];
  }
  const parts = name.split(/\s*(?:-|–|\bto\b)\s*/i);
  const a = season(parts[0] ?? '');
  const b = season(parts.at(-1) ?? '');
  return a !== undefined && b !== undefined && parts.length > 1 ? [a, b] : undefined;
}

/** The curriculum batch an intake falls under: the dated batch that covers it, else the programme's undated one. */
export function curriculumForIntake(dept: Pick<Department, 'curricula'>, intake: string, now: string): string | undefined {
  const i = codeIndex(intake);
  const dated = dept.curricula.filter((c) => !c.hidden).map((c) => ({ c, r: batchRange(c.name, now) }));
  return (dated.find((d) => d.r && i >= d.r[0] && i <= d.r[1]) ?? dated.find((d) => !d.r))?.c.id;
}

/** Student email domains seen on real UIU addresses or IT pages; the rest follow the same rule but aren't confirmed. */
const CONFIRMED_DOMAINS = new Set(['bscse', 'bsds', 'bsce', 'bba', 'bba-ais', 'baeng', 'bseco', 'bseee', 'bsseds', 'bssmsj', 'bpharm', 'bsbge', 'mba', 'mscse', 'mseco']);
/** Domains that aren't the degree's short name. */
const DOMAIN_PROGRAMMES: Record<string, string> = { 'bba-ais': 'bba-ais', baeng: 'english' };
/** Domains more than one programme uses: EMBA students have @mba addresses too, so the student has to say which. */
const SHARED_DOMAINS = new Set(['mba']);

/**
 * The programme a UIU student address points to: <name><digits>@<degree abbreviation>.uiu.ac.bd, e.g.
 * "@bscse.uiu.ac.bd" → BSCSE. Faculty addresses (@cse.uiu.ac.bd) and unknown domains give undefined. `shared` means
 * the domain also serves another programme, so `id` is only the likeliest one.
 */
export function programmeForEmail(c: Catalog, email: string): { id: string; confirmed: boolean; shared?: true } | undefined {
  const m = /@([a-z0-9-]+)\.uiu\.ac\.bd$/i.exec(email.trim());
  if (!m) return undefined;
  const domain = m[1]!.toLowerCase();
  const alias = DOMAIN_PROGRAMMES[domain];
  const dept = allDepartments(c).find((d) => (alias ? d.id === alias : d.program && !/\s/.test(d.program) && d.program.toLowerCase().replace(/[^a-z]/g, '') === domain));
  return dept ? { id: dept.id, confirmed: CONFIRMED_DOMAINS.has(domain), ...(SHARED_DOMAINS.has(domain) ? { shared: true as const } : {}) } : undefined;
}

/**
 * The intake batch in a UIU student address. The digits are the batch (3) then the serial: 4 digits on recent addresses,
 * 3 on older ones ("name241001@…" and "name2410001@…" are both Spring 2024). Not the "last 6 ID digits", as was assumed.
 */
export function intakeForEmail(c: Catalog, email: string): string | undefined {
  if (!programmeForEmail(c, email)) return undefined;
  return /^[a-z.]+(\d{2}[1-3])\d{3,4}@/i.exec(email.trim())?.[1];
}

/** The only addresses that can make a new account: a student's, <name><batch><serial>@<programme>.uiu.ac.bd. */
export const STUDENT_EMAIL_ONLY = 'Use your UIU student email, like name241001@bscse.uiu.ac.bd.';

/**
 * Whether an address has the student form: letters, then the 6 or 7 ID digits, at a programme subdomain
 * ("arahman241001@bscse.uiu.ac.bd"). Staff and faculty addresses ("alif@uiu.ac.bd", "teacher@cse.uiu.ac.bd") don't.
 */
export function isStudentEmail(email: string): boolean {
  return /^[a-z.]+\d{6,7}@[a-z0-9-]+\.uiu\.ac\.bd$/i.test(email.trim());
}

/** Whether an address is a UIU one (uiu.ac.bd or any of its subdomains). */
export function isUiuEmail(email: string): boolean {
  return /@([a-z0-9-]+\.)*uiu\.ac\.bd$/i.test(email.trim());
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
