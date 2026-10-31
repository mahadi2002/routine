/**
 * Student profile and UIU trimester codes. Pure: no UI or storage imports.
 *
 * The student ID is private: it is kept on the device and in the student's own synced data, and is
 * never put in section templates, exports, the audit log or anything other users can see.
 */

export interface Profile {
  name: string;
  departmentId: string;
  /** The programme's curriculum batch (a `CurriculumRef` id); the current batch when missing. */
  curriculumId?: string;
  /** Private. Digits only. */
  studentId: string;
  /** Storage path of the profile photo (`<uid>/avatar.<ext>` in the private avatars bucket), when signed in. */
  avatarPath?: string;
  updatedAt: string;
}

export type ProfileErrors = Partial<Record<'name' | 'departmentId' | 'studentId', string>>;

const TERMS = { '1': 'Spring', '2': 'Summer', '3': 'Fall' } as const;

/** "263" → "Fall 2026". Undefined for anything that isn't a trimester code. */
export function trimesterLabel(code: string): string | undefined {
  const m = /^(\d{2})([123])$/.exec(code);
  if (!m) return undefined;
  return `${TERMS[m[2] as keyof typeof TERMS]} 20${m[1]}`;
}

/** Removes spaces and dashes people type in IDs ("011 201 234", "011-201-234"). */
export function normalizeStudentId(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

export function validateProfile(p: Pick<Profile, 'name' | 'departmentId' | 'studentId'>, departmentIds: ReadonlySet<string>): ProfileErrors {
  const e: ProfileErrors = {};
  const name = p.name.trim();
  if (!name) e.name = 'Enter your name.';
  else if (name.length > 80) e.name = 'Use at most 80 characters.';
  if (!departmentIds.has(p.departmentId)) e.departmentId = 'Choose your programme.';
  const id = normalizeStudentId(p.studentId);
  if (!id) e.studentId = 'Enter your student ID.';
  else if (!/^\d{6,12}$/.test(id)) e.studentId = 'A student ID is 6 to 12 digits.';
  return e;
}
