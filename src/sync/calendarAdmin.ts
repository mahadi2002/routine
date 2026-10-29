import type { SupabaseClient } from '@supabase/supabase-js';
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
}

const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};

export async function listVersions(c: SupabaseClient, trimesterId: string): Promise<CalendarRow[]> {
  const { data, error } = await c.from('calendar_versions').select(CALENDAR_COLUMNS).eq('trimester_id', trimesterId).order('created_at', { ascending: false });
  fail(error);
  return data as CalendarRow[];
}

export async function createDraft(c: SupabaseClient, trimesterId: string, basedOn: number | null, content: CalendarRow['content'], note: string): Promise<CalendarRow> {
  const { data, error } = await c.from('calendar_versions').insert({ trimester_id: trimesterId, based_on: basedOn, content, note: note || null }).select(CALENDAR_COLUMNS).single();
  fail(error);
  return data as CalendarRow;
}

export async function updateVersion(c: SupabaseClient, id: string, patch: Partial<Pick<CalendarRow, 'content' | 'note' | 'status' | 'review_note' | 'pdf_path'>>): Promise<CalendarRow> {
  const { data, error } = await c.from('calendar_versions').update(patch).eq('id', id).select(CALENDAR_COLUMNS).single();
  fail(error);
  return data as CalendarRow;
}

export async function deleteDraft(c: SupabaseClient, id: string): Promise<void> {
  const { error } = await c.from('calendar_versions').delete().eq('id', id);
  fail(error);
}

/** Uploads the official PDF for a version and records its path. */
export async function attachPdf(c: SupabaseClient, row: CalendarRow, file: File): Promise<CalendarRow> {
  if (file.type !== 'application/pdf') throw new Error('Choose a PDF file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('The PDF must be 10 MB or smaller.');
  const path = `${row.trimester_id}/${row.id}.pdf`;
  const { error } = await c.storage.from('calendar-pdfs').upload(path, file, { upsert: true, contentType: 'application/pdf' });
  fail(error);
  return updateVersion(c, row.id, { pdf_path: path });
}

export function pdfUrl(c: SupabaseClient, path: string): string {
  return c.storage.from('calendar-pdfs').getPublicUrl(path).data.publicUrl;
}

export async function listAudit(c: SupabaseClient, limit = 50): Promise<AuditEntry[]> {
  const { data, error } = await c.from('audit_log').select('*').order('at', { ascending: false }).limit(limit);
  fail(error);
  return data as AuditEntry[];
}

export async function listStaff(c: SupabaseClient): Promise<{ email: string; role: string }[]> {
  const { data, error } = await c.rpc('list_staff');
  fail(error);
  return data as { email: string; role: string }[];
}

export async function setRole(c: SupabaseClient, email: string, role: 'editor' | 'admin' | null): Promise<void> {
  const { error } = await c.rpc('set_user_role', { target_email: email, new_role: role });
  fail(error);
}
