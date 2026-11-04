import type { SupabaseClient } from '@supabase/supabase-js';
import type { StaffRole, StaffScope } from '../engine/staff';
import { CALENDAR_COLUMNS, type CalendarRow } from './calendars';

/** Staff operations on calendar versions. RLS and the workflow trigger enforce who may do what. */

export interface AuditEntry {
  id: number;
  at: string;
  actor: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  /** The area the entry belongs to ('calendar' series or 'subject' prefix); null for team changes. */
  scope_kind: 'calendar' | 'subject' | 'area' | null;
  scope: string | null;
}

/** The calendar columns plus the author, which the staff screens need to know who may change a draft. */
const STAFF_COLUMNS = `${CALENDAR_COLUMNS},created_by`;

/**
 * Turns a database error into words a staff member can act on. The workflow's own messages (raised in SQL) are kept;
 * Postgres's generic refusals and "no row" results are explained.
 */
export function staffError(e: { message: string; code?: string }): Error {
  const m = e.message ?? '';
  if (/failed to fetch|network/i.test(m)) return new Error('Couldn’t reach the server. Check your connection and try again.');
  if (e.code === 'PGRST116' || /coerce the result to a single JSON object/i.test(m))
    return new Error('You can’t change this. It may belong to someone else, or your staff access may have changed. Reload to check.');
  if (/^permission denied|row-level security/i.test(m)) return new Error('You don’t have permission to do that. Your staff access may have changed; reload to check.');
  if (e.code === 'XX000' || /^server error$|internal/i.test(m)) return new Error('Something went wrong on the server. Nothing was lost on this screen; try again.');
  if (e.code === '23505' || /duplicate key/i.test(m)) return new Error('That already exists. Reload to see it, then change that one instead.');
  // Postgres's own wording (a check, a missing value, a bad number or date) means nothing to staff. 22023 is ours.
  if (/^(22(?!023)|23)/.test(e.code ?? '') || /violates|invalid input syntax|null value in column|relation "|column "/i.test(m)) {
    console.warn('Refused by the database:', e);
    return new Error('The server didn’t accept some of what was entered. Check the fields and try again.');
  }
  return new Error(m.charAt(0).toUpperCase() + m.slice(1));
}

const fail = (e: { message: string; code?: string } | null) => {
  if (e) throw staffError(e);
};

export async function listVersions(c: SupabaseClient, trimesterId: string): Promise<CalendarRow[]> {
  const { data, error } = await c.from('calendar_versions').select(STAFF_COLUMNS).eq('trimester_id', trimesterId).order('created_at', { ascending: false });
  fail(error);
  return data as CalendarRow[];
}

export async function createDraft(c: SupabaseClient, trimesterId: string, basedOn: number | null, content: CalendarRow['content'], note: string): Promise<CalendarRow> {
  const { data, error } = await c.from('calendar_versions').insert({ trimester_id: trimesterId, based_on: basedOn, content, note: note || null }).select(STAFF_COLUMNS).single();
  fail(error);
  return data as CalendarRow;
}

export async function updateVersion(c: SupabaseClient, id: string, patch: Partial<Pick<CalendarRow, 'content' | 'note' | 'status' | 'review_note' | 'pdf_path'>>): Promise<CalendarRow> {
  const { data, error } = await c.from('calendar_versions').update(patch).eq('id', id).select(STAFF_COLUMNS).single();
  fail(error);
  return data as CalendarRow;
}

export async function deleteDraft(c: SupabaseClient, id: string): Promise<void> {
  // A delete the rules don't allow removes no rows and reports no error, so check that it removed this one.
  const { data, error } = await c.from('calendar_versions').delete().eq('id', id).select('id');
  fail(error);
  if (!data?.length) throw new Error('You can’t delete this draft. Only its author or an admin of this calendar can.');
}

/** Uploads the official PDF for a version and records its path. */
export async function attachPdf(c: SupabaseClient, row: CalendarRow, file: File): Promise<CalendarRow> {
  if (file.type !== 'application/pdf') throw new Error('Choose a PDF file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('The PDF must be 10 MB or smaller.');
  // Uploaded PDFs are never overwritten (insert-only bucket): each upload gets its own name, so the
  // file behind a published version can't be swapped later.
  const path = `${row.trimester_id}/${row.id}-${crypto.randomUUID()}.pdf`;
  const { error } = await c.storage.from('calendar-pdfs').upload(path, file, { upsert: false, contentType: 'application/pdf' });
  fail(error);
  return updateVersion(c, row.id, { pdf_path: path });
}

export function pdfUrl(c: SupabaseClient, path: string): string {
  return c.storage.from('calendar-pdfs').getPublicUrl(path).data.publicUrl;
}

/** Filters for the audit log (F14): action prefixes like 'person.', one actor, a date range (YYYY-MM-DD, Dhaka days). */
export interface AuditFilter {
  prefixes?: string[];
  actor?: string;
  from?: string;
  to?: string;
}
/** The newest entries the caller may see (RLS decides), filtered; `offset` pages back through older ones. */
export async function listAudit(c: SupabaseClient, limit = 50, f: AuditFilter = {}, offset = 0): Promise<AuditEntry[]> {
  let q = c.from('audit_log').select('*');
  if (f.prefixes?.length) q = q.or(f.prefixes.map((p) => `action.like.${p}*`).join(','));
  if (f.actor) q = q.eq('actor', f.actor);
  if (f.from) q = q.gte('at', `${f.from}T00:00:00+06:00`);
  if (f.to) q = q.lte('at', `${f.to}T23:59:59.999+06:00`);
  const { data, error } = await q.order('at', { ascending: false }).range(offset, offset + limit - 1);
  fail(error);
  return data as AuditEntry[];
}

export interface StaffMember {
  user_id: string;
  email: string;
  role: StaffRole;
  scopes: StaffScope[];
  expires_at: string | null;
  created_at: string;
  is_you: boolean;
}

/** The team the caller manages, themself first: everyone for the super admin, their reps for an admin. */
export async function listTeam(c: SupabaseClient): Promise<StaffMember[]> {
  const { data, error } = await c.rpc('staff_list');
  fail(error);
  return data as StaffMember[];
}

/** Appoints or changes a staff member. The database refuses anything above the caller's own powers. */
export async function setStaff(c: SupabaseClient, email: string, role: Exclude<StaffRole, 'super_admin'>, scopes: StaffScope[], expiresAt: string | null): Promise<void> {
  const { error } = await c.rpc('staff_set', { target_email: email, new_role: role, new_scopes: scopes, new_expires_at: expiresAt });
  fail(error);
}

export async function removeStaff(c: SupabaseClient, userId: string): Promise<void> {
  const { error } = await c.rpc('staff_remove', { target: userId });
  fail(error);
}
