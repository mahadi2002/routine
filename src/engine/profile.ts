/**
 * Student profile and UIU trimester codes. Pure: no UI or storage imports.
 *
 * The student ID is private: it is kept on the device and in the student's own synced data, and is
 * never put in section templates, exports, the audit log or anything other users can see.
 */

export interface Profile {
  name: string;
  departmentId: string;
  /** Private. Digits only. */
  studentId: string;
  /** Admission trimester as a UIU code, e.g. "223" = Fall 2022. */
  admitted: string;
  /** Storage path of the profile photo (`<uid>/avatar.<ext>` in the private avatars bucket), when signed in. */
  avatarPath?: string;
  updatedAt: string;
}

export type ProfileErrors = Partial<Record<'name' | 'departmentId' | 'studentId' | 'admitted', string>>;

const TERMS = { '1': 'Spring', '2': 'Summer', '3': 'Fall' } as const;

/** "263" → "Fall 2026". Undefined for anything that isn't a trimester code. */
export function trimesterLabel(code: string): string | undefined {
  const m = /^(\d{2})([123])$/.exec(code);
  if (!m) return undefined;
  return `${TERMS[m[2] as keyof typeof TERMS]} 20${m[1]}`;
}

/** Trimester codes from `latest` back `count` trimesters, newest first: 263, 262, 261, 253… */
export function recentTrimesters(latest: string, count: number): string[] {
  const m = /^(\d{2})([123])$/.exec(latest);
  if (!m) return [];
  let year = Number(m[1]);
  let term = Number(m[2]);
  const out: string[] = [];
  for (let i = 0; i < count && year >= 0; i++) {
    out.push(`${String(year).padStart(2, '0')}${term}`);
    if (--term === 0) {
      term = 3;
      year--;
    }
  }
  return out;
}

/** Removes spaces and dashes people type in IDs ("011 201 234", "011-201-234"). */
export function normalizeStudentId(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

export function validateProfile(p: Pick<Profile, 'name' | 'departmentId' | 'studentId' | 'admitted'>, departmentIds: ReadonlySet<string>): ProfileErrors {
  const e: ProfileErrors = {};
  const name = p.name.trim();
  if (!name) e.name = 'Enter your name.';
  else if (name.length > 80) e.name = 'Use at most 80 characters.';
  if (!departmentIds.has(p.departmentId)) e.departmentId = 'Choose your department.';
  const id = normalizeStudentId(p.studentId);
  if (!id) e.studentId = 'Enter your student ID.';
  else if (!/^\d{6,12}$/.test(id)) e.studentId = 'A student ID is 6 to 12 digits.';
  if (!trimesterLabel(p.admitted)) e.admitted = 'Choose the trimester you were admitted in.';
  return e;
}
