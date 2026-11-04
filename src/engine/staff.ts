/**
 * Staff roles, mirrored from the database (supabase/migrations/*_staff_roles_v2.sql), which enforces them.
 * The app uses these only to decide what to show; every action is checked again by the database.
 */
export type StaffRole = 'super_admin' | 'admin' | 'rep';

export interface StaffScope {
  /**
   * 'calendar': an academic calendar series; 'subject': section templates for a course-code prefix; 'area': a part of
   * the console ('catalog' programmes and courses, 'content' announcements, 'people' student accounts).
   */
  kind: 'calendar' | 'subject' | 'area';
  /** 'undergraduate' / 'graduate' / 'pharmacy', a prefix such as 'CSE', or an area id. */
  scope: string;
}

export interface StaffInfo {
  role: StaffRole;
  scopes: StaffScope[];
  /** Signed in with a second factor on this session; staff powers need it. */
  mfaOk: boolean;
}

export const ROLE_LABEL: Record<StaffRole, string> = { super_admin: 'Super admin', admin: 'Admin', rep: 'Rep' };

const RANK: Record<StaffRole, number> = { super_admin: 3, admin: 2, rep: 1 };

/** Calendar series staff can be assigned to. */
export const CALENDAR_SERIES = [
  { id: 'undergraduate', label: 'Undergraduate calendar' },
  { id: 'graduate', label: 'Graduate calendar' },
  { id: 'pharmacy', label: 'Pharmacy calendar' },
] as const;

/** Console areas staff can be assigned to (staff_scopes kind 'area'). */
export const STAFF_AREAS = [
  { id: 'catalog', label: 'Programmes and courses' },
  { id: 'content', label: 'Announcements' },
  { id: 'people', label: 'Student accounts' },
] as const;
export type StaffArea = (typeof STAFF_AREAS)[number]['id'];

/** Same rule as private.can(): the super admin may act everywhere; others need the role and the area. */
export function staffCan(staff: StaffInfo | null, kind: StaffScope['kind'], scope: string, minRole: StaffRole = 'rep'): boolean {
  if (!staff?.mfaOk) return false;
  if (staff.role === 'super_admin') return true;
  return RANK[staff.role] >= RANK[minRole] && staff.scopes.some((s) => s.kind === kind && s.scope === scope);
}

/** Same as private.calendar_series(): 'uiu-263' → 'undergraduate', 'uiu-263-graduate' → 'graduate'. */
export function calendarSeries(trimesterId: string): string {
  const m = /^[a-z]+-\d{3}-([a-z][a-z-]*)$/.exec(trimesterId);
  return m ? m[1]! : 'undergraduate';
}

/** Same as private.subject_of(): 'CSE 3421' → 'CSE'. */
export function subjectOf(courseCode: string): string {
  return (/^[A-Za-z]+/.exec(courseCode)?.[0] ?? '').toUpperCase();
}

/**
 * Areas a staff member can hand out (to reps; only the super admin appoints admins). Every area for the super admin and
 * for admins (owner decision, 4 Nov 2026, mirrors private.staff_set); none for reps or without two-step sign-in.
 */
export function assignableScopes(staff: StaffInfo | null): StaffScope[] | 'any' {
  if (!staff?.mfaOk) return [];
  return staff.role === 'super_admin' || staff.role === 'admin' ? 'any' : [];
}

export function scopeLabel(s: StaffScope): string {
  if (s.kind === 'calendar') return CALENDAR_SERIES.find((c) => c.id === s.scope)?.label ?? `${s.scope} calendar`;
  if (s.kind === 'area') return STAFF_AREAS.find((a) => a.id === s.scope)?.label ?? s.scope;
  return `${s.scope} templates`;
}
