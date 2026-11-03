/**
 * Student profile and UIU trimester codes. Pure: no UI or storage imports.
 *
 * The student ID is private: it is kept on the device and in the student's own synced data, and is
 * never put in section templates, exports, the audit log or anything other users can see.
 */

export interface Profile {
  name: string;
  /** What the app calls the student in greetings ("Good morning, Tanmay"); the first name when empty. */
  greetingName?: string;
  departmentId: string;
  /** The programme's curriculum batch (a `CurriculumRef` id); the current batch when missing. */
  curriculumId?: string;
  /** Which trimester (or B.Pharm semester) of the programme the student is in now: 1 = first. */
  termNumber?: number;
  /** The intake batch, as a term code: "241" = Spring 2024. Decides the curriculum and the current term. */
  intake?: string;
  /** Private. Digits only. */
  studentId: string;
  /** Storage path of the profile photo (`<uid>/avatar.<ext>` in the private avatars bucket), when signed in. */
  avatarPath?: string;
  updatedAt: string;
}

export type ProfileErrors = Partial<Record<'name' | 'greetingName' | 'departmentId' | 'curriculumId' | 'termNumber' | 'studentId', string>>;

/**
 * The longest a student may study, in terms, from UIU's Academic Information Policies: undergraduate programmes
 * 7 years (21 trimesters), graduate programmes 5 years (15 trimesters). B.Pharm counts semesters, two a year (14).
 */
export function maxTerm(programme: { level?: string; calendar?: string } | undefined): number {
  if (programme?.calendar === 'pharmacy') return 14;
  return programme?.level === 'graduate' ? 15 : 21;
}

/** The longest any programme allows. */
export const MAX_TERM = 21;

/** The name to greet with: the chosen greeting name, else the first word of the name. */
export function greetName(p: Pick<Profile, 'name' | 'greetingName'>): string {
  return p.greetingName?.trim() || p.name.trim().split(/\s+/)[0] || '';
}

/** The trimester `n` trimesters before (negative) or after `code`: ("263", -2) → "261". */
export function shiftTrimester(code: string, n: number): string {
  const i = Number(code.slice(0, 2)) * 3 + Number(code[2]) - 1 + n;
  return `${String(Math.floor(i / 3)).padStart(2, '0')}${(i % 3) + 1}`;
}

const SEASONS = ['Spring', 'Summer', 'Fall'] as const;

/** "263" → "Fall 2026". */
export function intakeName(code: string): string {
  return `${SEASONS[Number(code[2]) - 1]} 20${code.slice(0, 2)}`;
}

/** Running index of a term code: trimesters count three a year; semester programmes (B.Pharm) Spring and Fall only. */
function termIndex(code: string, semester: boolean): number {
  const y = Number(code.slice(0, 2));
  const t = Number(code[2]);
  return semester ? y * 2 + (t === 3 ? 1 : 0) : y * 3 + t - 1;
}
function termCode(i: number, semester: boolean): string {
  return semester ? `${String(Math.floor(i / 2)).padStart(2, '0')}${i % 2 ? 3 : 1}` : `${String(Math.floor(i / 3)).padStart(2, '0')}${(i % 3) + 1}`;
}

/** Which term of the programme a student who joined in `intake` is in during `now`: 1 = joined this term. */
export function termsSince(intake: string, now: string, semester: boolean): number {
  return termIndex(now, semester) - termIndex(intake, semester) + 1;
}

/** The intake of a student in their `term`th term during `now`. */
export function intakeForTerm(now: string, term: number, semester: boolean): string {
  return termCode(termIndex(now, semester) - term + 1, semester);
}

/** The intakes a student can be from during `now`, newest first: up to `count` terms back. */
export function intakeOptions(now: string, semester: boolean, count: number): string[] {
  return Array.from({ length: count }, (_, k) => termCode(termIndex(now, semester) - k, semester));
}

/** The first trimester of a batch named like "Summer 2026 onwards" or "Spring 2023-Summer 2026". */
export function batchStart(name: string): string | undefined {
  const m = /^(Spring|Summer|Fall) 20(\d{2})\b/.exec(name.trim());
  return m ? `${m[2]}${{ Spring: 1, Summer: 2, Fall: 3 }[m[1] as 'Spring' | 'Summer' | 'Fall']}` : undefined;
}

/**
 * Whether a student in their `termNumber`th trimester now started before the batch began, so the batch's
 * course list may not be theirs (UIU trimester programmes; three a year).
 */
export function startedBeforeBatch(currentCode: string, termNumber: number, batchName: string): boolean {
  const start = batchStart(batchName);
  return !!start && shiftTrimester(currentCode, 1 - termNumber) < start;
}

/** Removes spaces and dashes people type in IDs ("011 201 234", "011-201-234"). */
export function normalizeStudentId(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

/**
 * Checks the profile. `curriculumIds` are the chosen programme's batches: when given, a batch and the
 * current term number are required too (first-run setup and Settings). `termLimit` is the programme's `maxTerm`.
 */
export function validateProfile(
  p: Pick<Profile, 'name' | 'greetingName' | 'departmentId' | 'curriculumId' | 'termNumber' | 'studentId'>,
  departmentIds: ReadonlySet<string>,
  curriculumIds?: ReadonlySet<string>,
  termLimit = MAX_TERM,
): ProfileErrors {
  const e: ProfileErrors = {};
  const name = p.name.trim();
  if (!name) e.name = 'Enter your name.';
  else if (name.length > 80) e.name = 'Use at most 80 characters.';
  if ((p.greetingName?.trim().length ?? 0) > 40) e.greetingName = 'Use at most 40 characters.';
  if (!departmentIds.has(p.departmentId)) e.departmentId = 'Choose your programme.';
  else if (curriculumIds) {
    if (curriculumIds.size && !curriculumIds.has(p.curriculumId ?? '')) e.curriculumId = 'Choose your curriculum.';
    const t = p.termNumber;
    if (t === undefined || Number.isNaN(t)) e.termNumber = 'Enter which trimester you are in.';
    else if (!Number.isInteger(t) || t < 1 || t > termLimit) e.termNumber = `Use a number from 1 to ${termLimit}.`;
  }
  const id = normalizeStudentId(p.studentId);
  if (!id) e.studentId = 'Enter your student ID.';
  else if (!/^\d{6,12}$/.test(id)) e.studentId = 'A student ID is 6 to 12 digits.';
  return e;
}
