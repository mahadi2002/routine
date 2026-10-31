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
  /** Private. Digits only. */
  studentId: string;
  /** Storage path of the profile photo (`<uid>/avatar.<ext>` in the private avatars bucket), when signed in. */
  avatarPath?: string;
  updatedAt: string;
}

export type ProfileErrors = Partial<Record<'name' | 'greetingName' | 'departmentId' | 'curriculumId' | 'termNumber' | 'studentId', string>>;

/** The longest programme (EEE, 12 trimesters) plus room for students who take longer. */
export const MAX_TERM = 20;

/** The name to greet with: the chosen greeting name, else the first word of the name. */
export function greetName(p: Pick<Profile, 'name' | 'greetingName'>): string {
  return p.greetingName?.trim() || p.name.trim().split(/\s+/)[0] || '';
}

const TERMS = { '1': 'Spring', '2': 'Summer', '3': 'Fall' } as const;

/** "263" → "Fall 2026". Undefined for anything that isn't a trimester code. */
export function trimesterLabel(code: string): string | undefined {
  const m = /^(\d{2})([123])$/.exec(code);
  if (!m) return undefined;
  return `${TERMS[m[2] as keyof typeof TERMS]} 20${m[1]}`;
}

/** The trimester `n` trimesters before (negative) or after `code`: ("263", -2) → "261". */
export function shiftTrimester(code: string, n: number): string {
  const i = Number(code.slice(0, 2)) * 3 + Number(code[2]) - 1 + n;
  return `${String(Math.floor(i / 3)).padStart(2, '0')}${(i % 3) + 1}`;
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
 * current term number are required too (first-run setup and Settings).
 */
export function validateProfile(
  p: Pick<Profile, 'name' | 'greetingName' | 'departmentId' | 'curriculumId' | 'termNumber' | 'studentId'>,
  departmentIds: ReadonlySet<string>,
  curriculumIds?: ReadonlySet<string>,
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
    else if (!Number.isInteger(t) || t < 1 || t > MAX_TERM) e.termNumber = `Use a number from 1 to ${MAX_TERM}.`;
  }
  const id = normalizeStudentId(p.studentId);
  if (!id) e.studentId = 'Enter your student ID.';
  else if (!/^\d{6,12}$/.test(id)) e.studentId = 'A student ID is 6 to 12 digits.';
  return e;
}
